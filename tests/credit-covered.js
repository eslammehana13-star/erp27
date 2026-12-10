// شيك «اتغطّى بإيداع»: يخرج من المفتوح، يفضي حد الائتمان بقيمته مرة واحدة بالظبط، وميتحسبش مرتين.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOT = process.env.SHOT || '/tmp/t/credit-covered.png';
let fails = 0;
const ok = (c, label, extra) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

const seed = {
  erp_customers: [
    { id: 'cA', name: 'تاجر أ', code: 'T01', creditLimit: 10000, payType: 'credit', openingBalance: 10000, openingBalanceDate: '2025-01-01', createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cB', name: 'تاجر ب', code: 'T02', creditLimit: 10000, payType: 'credit', openingBalance: 10000, openingBalanceDate: '2025-01-01', createdAt: '2025-01-01T00:00:00Z' },
  ],
  erp_products: [], erp_settings: {},
};

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1200 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/index.html'); await sleep(600);
  await p.evaluate((s) => { localStorage.clear(); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }, seed);

  const checks = () => p.evaluate(() => JSON.parse(localStorage.getItem('erp_checks') || '[]'));
  const receipts = () => p.evaluate(() => JSON.parse(localStorage.getItem('erp_receipts') || '[]'));
  const alertsTxt = async () => { await p.goto(BASE + '/index.html'); await sleep(1500); return p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')); };
  const bal = async (who) => {
    await p.goto(BASE + '/customers.html'); await sleep(1300);
    const v = await p.evaluate((who) => {
      const tr = [...document.querySelectorAll('#custBody tr')].find((x) => x.innerText.includes(who));
      if (!tr) return null;
      return [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim());
    }, who);
    if (!v) return null;
    // خانة الرصيد فيها كمان «المتاح X من Y» — بنقرا أول رقمين
    const nums = (String(v[6]).match(/-?[\d,]+(?:\.\d+)?/g) || []).map((x) => Number(x.replace(/,/g, '')));
    return { bal: nums[0], avail: nums.length > 1 ? nums[1] : null, txt: String(v[6]).replace(/\s+/g, ' ') };
  };
  const addCheck = async (cust, amount, number) => {
    await p.goto(BASE + '/checks.html'); await sleep(1200);
    await p.evaluate(({ cust, amount, number, today }) => {
      const $ = (id) => document.getElementById(id);
      $('a_customer').value = cust; $('a_amount').value = String(amount); $('a_number').value = number;
      $('a_bank').value = 'بنك مصر'; $('a_due').value = '2026-12-20'; $('a_date').value = today;
      document.getElementById('ckForm').dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }, { cust, amount, number, today });
    await sleep(500);
  };

  // 1) تاجر أ على الحد بالكامل → تنبيه ائتمان
  let t = await alertsTxt();
  ok(/تاجر أ/.test(t) && /قربوا من حد الائتمان|حد الائتمان/.test(t), 'تاجر أ على 100% من حده → ظاهر في تنبيه الائتمان');

  // 2) شيك 4,000 بيتسجل → الرصيد 6,000 (الحد اتفضى بـ4,000 من لحظة تسجيل الشيك)
  await addCheck('cA', 4000, '44444');
  const b1 = await bal('تاجر أ');
  ok(b1.bal === 6000 && b1.avail === 4000, 'بعد تسجيل الشيك: الرصيد 6,000 والمتاح من الحد 4,000', b1);
  t = await alertsTxt();
  ok(!/تاجر أ/.test(t), 'تاجر أ خرج من تنبيه الائتمان (60% < 85%)');

  // 3) الإيداع اللي غطّى الشيك اتسجل كسند لوحده → قبل الإغلاق الرصيد بيتخصم مرتين (2,000)
  await p.evaluate(() => {
    const r = JSON.parse(localStorage.getItem('erp_receipts') || '[]');
    r.push({ id: 'rDepA', customerId: 'cA', amount: 4000, method: 'bank_transfer', date: new Date().toISOString() });
    localStorage.setItem('erp_receipts', JSON.stringify(r));
  });
  const b2 = await bal('تاجر أ');
  ok(b2.bal === 2000 && b2.avail === 8000, 'قبل الإغلاق: الشيك والإيداع الاتنين بيخصموا (2,000، متاح 8,000) — ده الحساب المكرر', b2);

  // 4) اقفله من صفحة الشيكات كـ«اتغطّى بإيداع» مع علامة السند اللوحده
  //    (جدول الشيكات وأزرار الإقفال مكانهم checks.html بعد ما الصفحات اتفصلت)
  await p.goto(BASE + '/checks.html'); await sleep(1400);
  await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#body tr')].find((x) => x.innerText.includes('44444'));
    tr.querySelector('[data-ck="close"]').click();
  });
  await sleep(400);
  const pv = await p.evaluate(() => {
    const tr = document.querySelector('#body tr .c-reason').closest('tr');
    const sel = tr.querySelector('.c-reason'); sel.value = 'covered_deposit'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const chk = tr.querySelector('.c-keep'); chk.checked = true; chk.dispatchEvent(new Event('change', { bubbles: true }));
    const prev = (tr.querySelector('#c_prev') || {}).innerText || '';
    window.__alerts = []; const oa = window.alert; window.alert = (m) => window.__alerts.push(String(m));
    tr.querySelector('[data-close-save]').click();
    window.alert = oa;
    return { prev, alerts: window.__alerts };
  });
  // نص المعاينة بقى بيتكتب بمنزلتين وسهم: «رصيد العميل: 2,000.00 → 6,000.00»
  ok(/رصيد العميل:\s*2,000(\.00)?\s*(→|-|>)?\s*6,000(\.00)?/.test(pv.prev.replace(/\s+/g, ' ')), 'المعاينة: 2,000 → 6,000', pv.prev);
  await sleep(600);
  let ck = await checks();
  const ckA = ck.find((c) => c.checkNumber === '44444');
  ok(ckA && ckA.status === 'covered_deposit' && ckA.receiptVoided === true, 'الشيك اتقفل «اتغطّى بإيداع» وسند الشيك اتلغي', ckA && [ckA.status, ckA.receiptVoided]);
  const rcA = (await receipts()).filter((r) => r.customerId === 'cA');
  ok(rcA.length === 2 && rcA.filter((r) => !r.voided).length === 1, 'الإيداع محسوب مرة واحدة بس (سند واحد شغال)', rcA.map((r) => [r.amount, !!r.voided]));

  // 5) الرصيد 6,000 → المتاح من الحد 4,000 بالظبط (مش 8,000 ومش 0)
  const balA = await bal('تاجر أ');
  ok(balA.bal === 6000, 'الرصيد 6,000: الحد اتفضى بقيمة الشيك مرة واحدة', balA);
  ok(balA.avail === 4000 && 10000 - balA.bal === 4000, 'المتاح من الحد = 4,000 بالظبط = قيمة الشيك', balA);
  t = await alertsTxt();
  ok(!/تاجر أ/.test(t) && !/44444/.test(t), 'مفيش تنبيه ائتمان ولا تنبيه شيك على التاجر ده');
  await p.goto(BASE + '/checks.html'); await sleep(1300);
  const kpi = await p.evaluate(() => document.getElementById('kpis').innerText.replace(/\s+/g, ' '));
  ok(/خرجت من المفتوح بسبب 1 /.test(kpi) && /شيكات مفتوحة 0 /.test(kpi), 'KPI: واحد خرج من المفتوح بسبب، ومفيش شيكات مفتوحة', kpi.slice(0, 160));

  // 6) الحالة التانية: مفيش سند إيداع متسجل — قفله هو اللي بيسجل الفلوس، مرة واحدة
  await addCheck('cB', 3000, '55555');
  const bB1 = await bal('تاجر ب');
  ok(bB1.bal === 7000 && bB1.avail === 3000, 'تاجر ب: بعد الشيك 7,000 والمتاح 3,000', bB1);
  await p.goto(BASE + '/checks.html'); await sleep(1400);
  await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#body tr')].find((x) => x.innerText.includes('55555'));
    tr.querySelector('[data-ck="close"]').click();
  });
  await sleep(400);
  await p.evaluate(() => {
    const tr = document.querySelector('#body tr .c-reason').closest('tr');
    const sel = tr.querySelector('.c-reason'); sel.value = 'covered_deposit'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    const chk = tr.querySelector('.c-keep'); chk.checked = false; chk.dispatchEvent(new Event('change', { bubbles: true }));
    window.__alerts = []; const oa = window.alert; window.alert = (m) => window.__alerts.push(String(m));
    tr.querySelector('[data-close-save]').click();
    window.alert = oa;
  });
  await sleep(600);
  ck = await checks();
  const ckB = ck.find((c) => c.checkNumber === '55555');
  ok(ckB && ckB.status === 'covered_deposit' && !ckB.receiptVoided, 'سند الشيك فضل (مفيش سند إيداع تاني)', ckB && [ckB.status, ckB.receiptVoided]);
  const rcB = (await receipts()).filter((r) => r.customerId === 'cB');
  ok(rcB.length === 1 && rcB.filter((r) => !r.voided).length === 1, 'الفلوس متسجلة مرة واحدة بس لتاجر ب', rcB.map((r) => [r.amount, !!r.voided]));
  const bB2 = await bal('تاجر ب');
  ok(bB2.bal === 7000 && bB2.avail === 3000, 'تاجر ب فضل 7,000 والمتاح 3,000 بالظبط — متحسبش مرتين', bB2);

  // 7) شيك من غير سند قبض (مستورد) مقفول كـ«اتغطّى بإيداع»: لازم يسجل الفلوس بنفسه
  await p.evaluate(() => {
    const k = JSON.parse(localStorage.getItem('erp_checks') || '[]');
    k.push({ id: 'ckNoRcpt', customerId: 'cB', amount: 500, checkNumber: '99999', bankName: 'بنك مصر', dueDate: '2026-12-20', deliveryType: 'office', status: 'holding', receivedDate: '2026-11-01T12:00:00' });
    localStorage.setItem('erp_checks', JSON.stringify(k));
  });
  await p.goto(BASE + '/customers.html'); await sleep(1400);
  const before7 = await p.evaluate(() => [...document.querySelectorAll('#custBody tr')].find((x) => x.innerText.includes('تاجر ب')));
  await p.goto(BASE + '/checks.html'); await sleep(1300);
  await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#body tr')].find((x) => x.innerText.includes('99999'));
    tr.querySelector('[data-ck="close"]').click();
  });
  await sleep(400);
  await p.evaluate(() => {
    const tr = document.querySelector('#body tr .c-reason').closest('tr');
    const sel = tr.querySelector('.c-reason'); sel.value = 'covered_deposit'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    window.__alerts = []; const oa = window.alert; window.alert = (m) => window.__alerts.push(String(m));
    tr.querySelector('[data-close-save]').click();
    window.alert = oa;
  });
  await sleep(600);
  ck = await checks();
  const ckN = ck.find((c) => c.checkNumber === '99999');
  ok(ckN && ckN.status === 'covered_deposit' && !!ckN.receiptId, 'شيك من غير سند: الإغلاق سجّل سند قبض جديد', ckN && [ckN.status, ckN.receiptId]);
  const bB3 = await bal('تاجر ب');
  ok(bB3.bal === 6500 && bB3.avail === 3500, 'تاجر ب 6,500 والمتاح 3,500 — الـ500 اتخصمت مرة واحدة', bB3);

  await p.screenshot({ path: SHOT });
  await b.close();
  console.log(fails ? 'FAILURES: ' + fails : 'ALL PASS');
  process.exit(fails ? 1 : 0);
})();
