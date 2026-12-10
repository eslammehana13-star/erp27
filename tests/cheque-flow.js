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
    const m = await import('/erp-data-layer.js?v=r9');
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
    const m = await import('/erp-data-layer.js?v=r9');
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

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
