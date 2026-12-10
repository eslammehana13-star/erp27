// الشيك بيخرج من المفتوح بسبب متسجّل: اتغطّى بإيداع / اتلغى / مترجع — والرصيد بيتحسب من السبب، والشيك مش بيتمسح.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', typeof v === 'string' ? v : JSON.stringify(v));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOT = process.env.SHOT || '/tmp/t/checks-close.png';
let fails = 0;
const ok = (c, label, extra) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const seed = {
  erp_customers: [{ id: 'cA', name: 'تاجر أ', code: 'T01', creditLimit: 0, payType: 'credit', openingBalance: 10000, openingBalanceDate: '2025-01-01', createdAt: '2025-01-01T00:00:00Z' }],
  erp_products: [],
  erp_settings: {},
};

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1200 });
  const msgs = [];
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { msgs.push(d.message()); await d.accept(); });
  await p.goto(BASE + '/index.html'); await sleep(600);
  await p.evaluate((s) => { localStorage.clear(); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }, seed);

  const checks = () => p.evaluate(() => JSON.parse(localStorage.getItem('erp_checks') || '[]'));
  const receipts = () => p.evaluate(() => JSON.parse(localStorage.getItem('erp_receipts') || '[]'));
  const bal = async () => {
    await p.goto(BASE + '/customers.html'); await sleep(1300);
    const v = await p.evaluate(() => {
      const tr = [...document.querySelectorAll('#custBody tr')].find((x) => x.innerText.includes('تاجر أ'));
      if (!tr) return null;
      return [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim());
    });
    await p.goto(BASE + '/checks.html'); await sleep(1200);
    return v ? Number(String(v[6]).replace(/[^\d.-]/g, '')) : null;
  };
  const addCheck = async ({ amount, number }) => {
    await p.evaluate(({ amount, number, today }) => {
      const $ = (id) => document.getElementById(id);
      $('a_customer').value = 'cA'; $('a_amount').value = String(amount); $('a_number').value = number;
      $('a_bank').value = 'بنك مصر'; $('a_due').value = '2026-12-20'; $('a_date').value = today;
      document.getElementById('ckForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }, { amount, number, today });
    await sleep(500);
  };
  const openPanel = async (num) => {
    await p.evaluate((num) => {
      const $ = (id) => document.getElementById(id);
      $('f_status').value = 'all'; $('f_status').dispatchEvent(new Event('change'));
      const tr = [...document.querySelectorAll('#body tr')].find((x) => x.innerText.includes(num));
      const btn = tr && tr.querySelector('[data-ck="close"]');
      if (btn) btn.click();
    }, num);
    await sleep(300);
  };
  const closeAs = async (reason, { keep = false, note = '' } = {}) => {
    return p.evaluate(({ reason, keep, note }) => {
      const tr = document.querySelector('#body tr .c-reason') ? document.querySelector('#body tr .c-reason').closest('tr') : null;
      if (!tr) return { err: 'مفيش بانل' };
      const sel = tr.querySelector('.c-reason'); sel.value = reason; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const chk = tr.querySelector('.c-keep');
      if (chk) { chk.checked = keep; chk.dispatchEvent(new Event('change', { bubbles: true })); }
      tr.querySelector('.c-note').value = note; tr.querySelector('.c-note').dispatchEvent(new Event('input', { bubbles: true }));
      const prev = (tr.querySelector('#c_prev') || {}).innerText || '';
      window.__alerts = []; const oldAlert = window.alert; window.alert = (m) => { window.__alerts.push(String(m)); };
      tr.querySelector('[data-close-save]').click();
      window.alert = oldAlert;
      return { prev, alerts: window.__alerts };
    }, { reason, keep, note });
  };
  const rowOf = async (num) => p.evaluate((num) => {
    const tr = [...document.querySelectorAll('#body tr')].find((x) => x.innerText.includes(num));
    return tr ? tr.innerText.replace(/\s+/g, ' ').trim() : null;
  }, num);

  await p.goto(BASE + '/checks.html'); await sleep(1300);

  // ---------- 1) شيك عادي: بيتسجل مفتوح وبيخصم من الرصيد ----------
  await addCheck({ amount: 4000, number: '12345' });
  let ck = await checks();
  ok(ck.length === 1 && ck[0].status === 'holding' && !!ck[0].receiptId, 'الشيك اتسجل مفتوح ومربوط بسند قبض', ck.map((c) => [c.status, c.amount]));
  ok((await receipts()).length === 1, 'سند القبض اتسجل');
  ok((await bal()) === 6000, 'الرصيد بعد الشيك: 10,000 − 4,000 = 6,000');

  // ---------- 2) اتلغى: الشيك بيخرج من المفتوح، سند القبض بيتلغي، المديونية بترجع، والشيك مش بيتمسح ----------
  await openPanel('12345');
  const pvCancel = await p.evaluate(() => {
    const tr = document.querySelector('#body tr .c-reason').closest('tr');
    const sel = tr.querySelector('.c-reason'); sel.value = 'cancelled'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    return (tr.querySelector('#c_prev') || {}).innerText || '';
  });
  ok(/6,000(?:\.00)? → 10,000(?:\.00)?/.test(pvCancel.replace(/\s+/g, ' ')), 'معاينة «اتلغى» بتقول الرصيد هيرجع 6,000 → 10,000', pvCancel);
  const r1 = await closeAs('cancelled', { note: 'الشيك اتلغى من التاجر' });
  await sleep(400);
  ck = await checks();
  ok(ck.length === 1, 'الشيك لسه في السجل — مفيش حذف', ck.length);
  ok(ck[0].status === 'cancelled' && ck[0].closedReason === 'cancelled', 'السبب متسجل على الشيك', [ck[0].status, ck[0].closedReason]);
  ok(ck[0].closedNote === 'الشيك اتلغى من التاجر' && ck[0].closedDate === today, 'الملاحظة وتاريخ الإغلاق متسجلين', [ck[0].closedNote, ck[0].closedDate]);
  ok(ck[0].receiptVoided === true, 'سند القبض اتعلّم إنه ملغي');
  ok((await receipts())[0].voided === true, 'سند القبض نفسه voided');
  const row1 = await rowOf('12345');
  ok(/اتلغى/.test(row1) && /سند القبض اتلغى/.test(row1) && /الشيك اتلغى من التاجر/.test(row1), 'الصف بيعرض السبب والملاحظة وأثر السند', row1);
  ok((await bal()) === 10000, 'الرصيد رجع 10,000 من السبب مش من الشيك');
  const closeMsg = (r1.alerts || []).join(' | ');
  ok(/اتقفل/.test(closeMsg) && /6,000/.test(closeMsg) && /10,000/.test(closeMsg), 'رسالة التأكيد فيها الرصيد قبل وبعد', closeMsg);

  // ---------- 3) التنبيهات: الشيك المقفول مش في المفتوح ----------
  await p.goto(BASE + '/index.html'); await sleep(1500);
  const idx = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  ok(!idx.includes('12345'), 'الشيك المقفول مش ظاهر في تنبيهات النهاردة');
  await p.goto(BASE + '/checks.html'); await sleep(1200);
  const kpiTxt = await p.evaluate(() => document.getElementById('kpis').innerText.replace(/\s+/g, ' '));
  ok(/شيكات مفتوحة 0 /.test(kpiTxt), 'KPI: مفيش شيكات مفتوحة', kpiTxt.slice(0, 140));
  ok(/خرجت من المفتوح بسبب 1 /.test(kpiTxt), 'KPI: واحد خرج من المفتوح بسبب', kpiTxt);

  // ---------- 4) اتغطّى بإيداع، والإيداع متسجل كسند لوحده: متحسبش مرتين ----------
  await addCheck({ amount: 2000, number: '22222' });
  await p.evaluate(() => {
    const r = JSON.parse(localStorage.getItem('erp_receipts') || '[]');
    r.push({ id: 'rDep1', customerId: 'cA', amount: 2000, method: 'bank_transfer', date: new Date().toISOString() });
    localStorage.setItem('erp_receipts', JSON.stringify(r));
  });
  ok((await bal()) === 6000, 'قبل الإغلاق: 10,000 − 2,000 شيك − 2,000 إيداع = 6,000 (مكرر)');

  await openPanel('22222');
  const pvDep = await p.evaluate(() => {
    const tr = document.querySelector('#body tr .c-reason').closest('tr');
    const sel = tr.querySelector('.c-reason'); sel.value = 'covered_deposit'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const chk = tr.querySelector('.c-keep'); chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true }));
    return { prev: (tr.querySelector('#c_prev') || {}).innerText || '', keepShown: (tr.querySelector('.c-keepwrap') || {}).style.display !== 'none' };
  });
  ok(pvDep.keepShown, 'خيار «الإيداع متسجل كسند لوحده» بيظهر مع «اتغطّى بإيداع» بس');
  await closeAs('covered_deposit', { keep: true, note: 'إيداع 05/12 بنك مصر' });
  await sleep(400);
  ck = await checks();
  const ck2 = ck.find((c) => c.checkNumber === '22222');
  ok(ck2 && ck2.status === 'covered_deposit' && ck2.receiptVoided === true, 'اتغطّى بإيداع + سند لوحده: سند الشيك اتلغي', [ck2.status, ck2.receiptVoided]);
  ok((await bal()) === 8000, 'الرصيد 8,000: الإيداع اتخصم مرة واحدة بس (مش 6,000)');

  // ---------- 5) اتغطّى بإيداع من غير سند تاني: الفلوس وصلت فسند القبض بيفضل ----------
  await addCheck({ amount: 1000, number: '33333' });
  await openPanel('33333');
  await closeAs('covered_deposit', { keep: false, note: 'اتغطّى بإيداع' });
  await sleep(400);
  ck = await checks();
  const ck3 = ck.find((c) => c.checkNumber === '33333');
  ok(ck3 && ck3.status === 'covered_deposit' && !ck3.receiptVoided, 'سند القبض فضل (الفلوس وصلت)', [ck3.status, ck3.receiptVoided]);
  ok((await bal()) === 7000, 'الرصيد 7,000 — الشيك خرج من المفتوح والفلوس لسه محسوبة');

  // ---------- 6) تراجع: الشيك يرجع مفتوح ----------
  await p.evaluate(() => { document.getElementById('f_status').value = 'closed'; document.getElementById('f_status').dispatchEvent(new Event('change')); });
  await sleep(300);
  const reopenRes = await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#body tr')].find((x) => x.innerText.includes('12345'));
    const b = tr && tr.querySelector('[data-ck="reopen"]');
    if (!b) return false;
    b.click(); return true;
  });
  await sleep(500);
  ck = await checks();
  const ck1 = ck.find((c) => c.checkNumber === '12345');
  ok(reopenRes && ck1 && ck1.status === 'holding', 'تراجع رجّع الشيك مفتوح', ck1 && ck1.status);
  ok(ck1 && (ck1.reopenLog || []).length === 1, 'التراجع متسجل على الشيك', ck1 && ck1.reopenLog);
  ok((await bal()) === 3000, 'الرصيد 3,000: الشيك رجع يخصم (7,000 − 4,000)');

  // ---------- 7) الكشف بيقول سبب الخروج ----------
  await p.goto(BASE + '/statement.html'); await sleep(1300); // الكشف بقى صفحة لوحده
  const stTxt = await p.evaluate(() => {
    const pick = document.querySelector('#stPick [data-pick="cA"]') || document.querySelector('#stPick input[type=checkbox]');
    if (pick) { pick.checked = true; pick.dispatchEvent(new Event('change', { bubbles: true })); }
    document.getElementById('st_from').value = ''; document.getElementById('st_to').value = '';
    window.__alerts = []; const oldAlert = window.alert; window.alert = (m) => { window.__alerts.push(String(m)); };
    document.getElementById('stPreview').click();
    window.alert = oldAlert;
    return (document.getElementById('stPrevBody') || {}).innerText || ('ALERTS:' + window.__alerts.join('|'));
  });
  ok(/إيداع بدل الشيك/.test(stTxt), 'الكشف بيكتب «إيداع بدل الشيك» على سند اتلغي بسبب الإيداع', stTxt.slice(0, 200));

  await p.screenshot({ path: SHOT });
  await b.close();
  console.log(fails ? 'FAILURES: ' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
