// تاريخ بداية العمل الافتراضي: فاتورة جديدة بتاخد التاريخ المسجل، سنة مقفولة مرفوضة،
// والتاريخ المسجل لما يعدّي (أو يبقى في سنة مقفولة) البرنامج بيرجع للنهاردة.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const SHOT = process.env.SHOT || '';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FIXED = Date.parse('2026-12-30T10:00:00Z'); // 12:00 يوم 30 ديسمبر 2026 في القاهرة

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  // نسجّل الرسائل جوه الصفحة بدل نوافذ المتصفح: alert/confirm بيتستبدلوا بمُسجّل
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  await p.evaluateOnNewDocument(() => {
    window.__msgs = [];
    window.alert = (m) => { window.__msgs.push(String(m)); };
    window.confirm = (m) => { window.__msgs.push(String(m)); return true; };
  });
  const msgs = async () => p.evaluate(() => (window.__msgs || []).slice());
  await p.emulateTimezone('Africa/Cairo');
  await p.evaluateOnNewDocument((fixed) => {
    const Real = Date;
    class FakeDate extends Real {
      constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
      static now() { return fixed; }
    }
    window.Date = FakeDate;
  }, FIXED);

  const seed = async (settings) => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
    await p.evaluate((st) => {
      localStorage.clear();
      localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, discountRate: 0, creditLimit: 0, createdAt: '2026-01-01T00:00:00Z' }]));
      localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', code: 'M1', name: 'صنف أول', price: 1140, category: 'بوتاجازات', family: 'بوتاجازات' }]));
      localStorage.setItem('erp_year_lock', JSON.stringify({ 2026: { locked: true, early: true, lockedAt: '2026-12-21T10:00:00Z', totals: { customers: 1, closing: 0, movements: 0 }, snapshot: [{ id: 'c1', code: 'T01', name: 'تاجر أول', closing: 0, movements: 0 }] } }));
      localStorage.setItem('erp_settings', JSON.stringify(st));
    }, settings);
  };

  const openInvoices = async () => {
    await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  };

  // ١) مفيش تاريخ مسجل: كل حاجة زي ما هي (النهاردة)
  await seed({ tradeDealers: ['T01'] });
  await openInvoices();
  const none = await p.evaluate(() => ({ s: document.getElementById('s_date').value, cc: document.getElementById('cc_date').value, hint: document.getElementById('s_dateHint').textContent }));
  ok(none.s === '2026-12-30', 'مفيش إعداد → تاريخ الفاتورة النهاردة', none);
  ok(none.cc === '2026-12-30', 'مفيش إعداد → تاريخ ائتمان البوتجاز النهاردة', none);
  ok(/النهاردة/.test(none.hint) && !/الإعدادات/.test(none.hint), 'النص بيقول افتراضي النهاردة', none);

  // ٢) تاريخ مسجل 2027-01-01: الفاتورة الجديدة بتاخده + النص بيوضّح إنه الافتراضي
  await seed({ tradeDealers: ['T01'], workStartDay: '2027-01-01' });
  await openInvoices();
  const set = await p.evaluate(() => ({ s: document.getElementById('s_date').value, cc: document.getElementById('cc_date').value, hint: document.getElementById('s_dateHint').textContent }));
  ok(set.s === '2027-01-01', 'التاريخ المسجل → الفاتورة الجديدة بتاخد 2027-01-01', set);
  ok(set.cc === '2027-01-01', 'نفس التاريخ لائتمان البوتجاز', set);
  ok(/01\/01\/2027/.test(set.hint) && /الافتراضي/.test(set.hint), 'النص على الشاشة بيقول إن ده التاريخ الافتراضي', set);

  // ٣) حفظ فاتورة بالتاريخ الافتراضي من غير أي تأكيد «في المستقبل»
  await p.evaluate(() => { window.__msgs = []; });
  const saved = await p.evaluate(async () => {
    const cust = document.getElementById('s_customer');
    cust.value = 'c1';
    const row = document.querySelector('#lineItems .line-item');
    row.querySelector('.line-qty').value = '2';
    row.querySelector('.line-price').value = '1000';
    row.querySelector('.line-qty').dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('saleForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 900));
    const orders = JSON.parse(localStorage.getItem('erp_sales_orders') || '[]');
    return { count: orders.length, date: orders[0] && orders[0].date, invoiceNo: orders[0] && orders[0].invoiceNo, s: document.getElementById('s_date').value };
  });
  ok(saved.count === 1, 'الفاتورة اتحفظت', saved);
  ok(String(saved.date || '').startsWith('2027-01-01'), 'الفاتورة اتسجلت بتاريخ 2027-01-01', saved);
  const m1 = await msgs();
  ok(!m1.some((d) => /لسه في المستقبل/.test(d)), 'مفيش تأكيد «تاريخ في المستقبل» على التاريخ الافتراضي', m1);
  ok(saved.s === '2027-01-01', 'بعد الحفظ الخانة رجعت للتاريخ الافتراضي', saved);

  // ٤) تغيير التاريخ بالطريقة القديمة لسنة مقفولة (2026) → مرفوض قبل الحفظ
  await openInvoices();
  await p.evaluate(() => { window.__msgs = []; });
  const rejected = await p.evaluate(async () => {
    window.__msgs = [];
    window.alert = (m) => { window.__msgs.push(String(m)); };
    window.confirm = (m) => { window.__msgs.push(String(m)); return true; };
    const d = document.getElementById('s_date');
    d.value = '2026-12-29';
    d.dispatchEvent(new Event('input', { bubbles: true }));
    const cust = document.getElementById('s_customer');
    cust.value = 'c1';
    const row = document.querySelector('#lineItems .line-item');
    row.querySelector('.line-qty').value = '1';
    row.querySelector('.line-price').value = '500';
    row.querySelector('.line-qty').dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('saleForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 700));
    return { count: JSON.parse(localStorage.getItem('erp_sales_orders') || '[]').length, msgs: window.__msgs.slice() };
  });
  ok(rejected.count === 1, 'فاتورة 2026 في سنة مقفولة ماتحفظتش', rejected);
  ok((rejected.msgs || []).some((d) => /مقفولة/.test(d)), 'رسالة الرفض بتقول إن السنة مقفولة', rejected);

  // ٥) التاريخ المسجل بقى بكرة بس في سنة مقفولة (2026-12-31) → بيتجاهله ويستخدم النهاردة
  await seed({ tradeDealers: ['T01'], workStartDay: '2026-12-31' });
  await openInvoices();
  const lockedYear = await p.evaluate(() => document.getElementById('s_date').value);
  ok(lockedYear === '2026-12-30', 'تاريخ في سنة مقفولة بيتجاهله والبرنامج بيستخدم النهاردة', lockedYear);

  // ٦) التاريخ المسجل في الماضي (2026-01-05) → النهاردة
  await seed({ tradeDealers: ['T01'], workStartDay: '2026-01-05' });
  await openInvoices();
  const past = await p.evaluate(() => document.getElementById('s_date').value);
  ok(past === '2026-12-30', 'تاريخ مسجل في الماضي → البرنامج بيرجع للنهاردة', past);

  // ٧) التاريخ بيعدّي لوحده: نفس الإعداد 2027-01-01 و«النهاردة» بقى 2027-01-02
  const st = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    return m.defaultWorkDayStatus();
  });
  ok(st && st.today === '2026-12-30', 'حالة الإعداد بتقرا النهاردة من التقويم المحلي', st);

  // ٨) صفحة الإعدادات: الحفظ والمسح
  await p.goto(BASE + '/backup.html', { waitUntil: 'domcontentloaded' }); await sleep(800);
  const ui = await p.evaluate(async () => {
    document.getElementById('workStartDay').value = '2027-01-01';
    document.getElementById('btnSaveWorkDay').click();
    await new Promise((r) => setTimeout(r, 400));
    const afterSave = { saved: JSON.parse(localStorage.getItem('erp_settings') || '{}').workStartDay, note: document.getElementById('workDayNow').textContent, msg: document.getElementById('workDayMsg').textContent };
    document.getElementById('btnClearWorkDay').click();
    await new Promise((r) => setTimeout(r, 400));
    const afterClear = { saved: JSON.parse(localStorage.getItem('erp_settings') || '{}').workStartDay, note: document.getElementById('workDayNow').textContent };
    return { afterSave, afterClear };
  });
  ok(ui.afterSave.saved === '2027-01-01', 'صفحة الإعدادات بتحفظ التاريخ', ui);
  ok(/شغال/.test(ui.afterSave.note), 'النص بيقول إن الإعداد شغال', ui);
  ok(ui.afterClear.saved === '', 'زر المسح بيرجّع الإعداد فاضي', ui);
  ok(/مفيش تاريخ مسجل/.test(ui.afterClear.note), 'بعد المسح النص بيقول مفيش تاريخ مسجل', ui);

  // لقطة للإعدادات
  if (SHOT) { await p.evaluate(() => { document.getElementById('workStartDay').value = '2027-01-01'; document.getElementById('btnSaveWorkDay').click(); }); await sleep(500); await p.screenshot({ path: SHOT }); }

  ok(errs.length === 0, 'مفيش أخطاء جافاسكريبت في الصفحات', errs);
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
