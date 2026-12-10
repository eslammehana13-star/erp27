// حذف العميل: مايتحذفش وعليه أي أثر مالي أو متابعة،
// وسطور عميل اتحذف لازم تفضل في تقرير التجار باسم «(محذوف)» بدل ما الرقم ينزل لصفر.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  let dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); try { await d.accept(); } catch (e) {} });
  // نمسك رسايل الصفحة نفسها بدل ما نعتمد على التقاط الحوار
  const hookDialogs = () => p.evaluate(() => {
    window.__alerts = []; window.__confirms = [];
    window.alert = (m) => { window.__alerts.push(String(m)); };
    window.confirm = (m) => { window.__confirms.push(String(m)); return true; };
  });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));

  const seed = async () => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('erp_customers', JSON.stringify([
        { id: 'cA', name: 'عميل نضيف', code: 'T01', payType: 'cash', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
        { id: 'cB', name: 'عميل رصيد افتتاحي', code: 'T02', payType: 'credit', openingBalance: 500, openingBalanceDate: '2026-01-01', createdAt: '2025-01-01T00:00:00Z' },
        { id: 'cC', name: 'عميل متابعة', code: 'T03', payType: 'cash', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
        { id: 'cD', name: 'عميل فاتورة', code: 'T04', payType: 'cash', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      ]));
      localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 100, category: 'عام' }]));
      localStorage.setItem('erp_followups', JSON.stringify([{ id: 'f1', customerId: 'cC', date: '2026-03-02', kind: 'call', note: 'مكالمة' }]));
      localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02', 'T03', 'T04'] }));
    });
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  };

  const stillThere = (id) => p.evaluate((id) => JSON.parse(localStorage.getItem('erp_customers') || '[]').some((c) => c.id === id), id);

  const clickDelete = async (id) => {
    await p.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
    dialogs = [];
    await hookDialogs();
    const hit = await p.evaluate((id) => {
      const btn = document.querySelector(`[data-del="${id}"]`);
      if (!btn) return false;
      btn.click(); return true;
    }, id);
    await sleep(500);
    const seen = await p.evaluate(() => ({ alerts: window.__alerts || [], confirms: window.__confirms || [] }));
    dialogs = seen.alerts.concat(seen.confirms);
    return hit;
  };

  // ---------- 1) رصيد افتتاحي بس (500) يمنع الحذف ----------
  await seed();
  const hitB = await clickDelete('cB');
  ok(hitB, 'زر الحذف موجود للعميل صاحب الرصيد');
  ok(await stillThere('cB'), 'عميل عليه 500 رصيد افتتاحي مااتحذفش');
  ok(dialogs.some((m) => /رصيده/.test(m)), 'الرسالة بتقول إن السبب الرصيد', dialogs);

  // ---------- 2) متابعة بس تمنع الحذف ----------
  const hitC = await clickDelete('cC');
  ok(hitC, 'زر الحذف موجود للعميل صاحب المتابعة');
  ok(await stillThere('cC'), 'عميل عليه متابعة مااتحذفش');
  ok(dialogs.some((m) => /متابعات/.test(m)), 'الرسالة بتقول إن السبب المتابعات', dialogs);

  // ---------- 3) فاتورة متسلّمة تمنع الحذف ----------
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(600);
  await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'cD', items: [{ productId: 'p1', qty: 10, unitPrice: 100 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
  });
  await sleep(300);
  const hitD = await clickDelete('cD');
  ok(hitD, 'زر الحذف موجود للعميل صاحب الفاتورة');
  ok(await stillThere('cD'), 'عميل عليه فاتورة مااتحذفش');

  // ---------- 4) عميل نضيف بيتحذف عادي ----------
  const hitA = await clickDelete('cA');
  ok(hitA, 'زر الحذف موجود للعميل النضيف');
  ok(!(await stillThere('cA')), 'العميل النضيف اتحذف');
  ok(dialogs.some((m) => /تأكيد حذف/.test(m)), 'طلب تأكيد قبل الحذف', dialogs);

  // ---------- 5) سطور عميل اتحذف تفضل في تقرير التجار ----------
  const totalsBefore = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const t = m.getDealerTotals({ from: '2026-03-01', to: '2026-03-31' });
    return { rows: t.rows.map((r) => ({ key: r.key, name: r.name, qty: r.qty, gross: r.gross })), gross: t.totals.gross, count: t.totals.rows };
  });
  ok(totalsBefore.rows.some((r) => r.key === 'cD' && r.gross === 1000), 'قبل الحذف: صف العميل بجملة 1000', totalsBefore);

  // نحذف سجله مباشرة (زي لو اتحذف من نسخة قديمة أو استيراد)
  await p.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('erp_customers') || '[]').filter((c) => c.id !== 'cD');
    localStorage.setItem('erp_customers', JSON.stringify(list));
  });
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const totalsAfter = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js');
    const t = m.getDealerTotals({ from: '2026-03-01', to: '2026-03-31' });
    return { rows: t.rows.map((r) => ({ key: r.key, name: r.name, qty: r.qty, gross: r.gross })), gross: t.totals.gross, count: t.totals.rows };
  });
  const ghost = totalsAfter.rows.find((r) => r.key === 'cD');
  ok(!!ghost, 'سطر العميل المحذوف لسه ظاهر في تقرير التجار', totalsAfter);
  ok(ghost && ghost.gross === 1000, 'وجمله لسه 1000 مش صفر', ghost);
  ok(ghost && ghost.name === '(محذوف)', 'واسمه «(محذوف)»', ghost);
  ok(totalsAfter.gross === totalsBefore.gross, 'إجمالي التقرير ما اتغيرش بالحذف', { before: totalsBefore.gross, after: totalsAfter.gross });

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
