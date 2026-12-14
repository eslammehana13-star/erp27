// فلترة قوائم الساب على تجار إسلام بس: جدول حسابات الساب، سيل أوت الساب، وقوايم الاختيار.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const __DIR = __dirname;
const SOA_FIX = require('path').join(__DIR, 'fixtures', 'soa-mine.xlsx');
const SELL_FIX = require('path').join(__DIR, 'fixtures', 'sellout-mine.xlsx');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1100 });
  const errs = [];
  p.on('pageerror', e => errs.push('ERR ' + e.message));
  p.on('console', m => { if (m.type() === 'error') errs.push('c ' + m.text()); });
  p.on('dialog', async d => { errs.push('dialog: ' + d.message()); await d.accept(); });

  await p.goto(BASE + '/customers.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', createdAt: now, name: 'تاجر ألفا', code: '1000001', category: 'تجارة', openingBalance: 0, creditLimit: 0, payType: 'credit', changeLog: [] },
      { id: 'c2', createdAt: now, name: 'تاجر بيتا', code: '1000002', category: 'تجارة', openingBalance: 0, creditLimit: 0, payType: 'credit', changeLog: [] },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['1000001', '1000002'] }));
  });

  // ---- 1) حسابات الساب الشهرية: جدول المطابقة ----
  await p.goto(BASE + '/sap-accounts.html', { waitUntil: 'networkidle2' });
  await (await p.$('#file')).uploadFile(SOA_FIX);
  await sleep(2500);
  const r1 = await p.evaluate(() => ({
    rows: document.querySelectorAll('#matchBody tr').length,
    text: document.getElementById('matchBody').innerText,
    sum: document.getElementById('matchSummary').innerText,
    opts: [...document.querySelectorAll('#matchBody select option')].map(o => o.textContent).join('|'),
  }));
  ok(r1.rows === 2, 'جدول مطابقة الحسابات: صفين بس (حساباتي) — طلع ' + r1.rows);
  ok(!/1000009|Not Mine/.test(r1.text), 'حساب الشركة 1000009 مش ظاهر في الجدول');
  ok(/متخفي/.test(r1.sum), 'الملخص بيقول إن حسابات تانية متخفية');
  ok(!/1000009/.test(r1.opts), 'قايمة العملاء في الاختيار مفيهاش أكواد بره تجاري');

  // ---- 2) سيل أوت الساب: القايمة والإجمالي ----
  await p.goto(BASE + '/sellout.html', { waitUntil: 'networkidle2' });
  await (await p.$('#file')).uploadFile(SELL_FIX);
  await sleep(2500);
  const r2 = await p.evaluate(() => ({
    rows: document.querySelectorAll('#custTable tbody tr').length,
    text: document.getElementById('custTable').innerText,
    warn: document.getElementById('warn_m').innerText,
    kpis: document.getElementById('kpis_m').innerText,
    matrix: document.getElementById('matrix').innerText,
    filterOpts: [...document.querySelectorAll('#custFilter option')].map(o => o.textContent).join('|'),
  }));
  ok(r2.rows === 3, 'سيل أوت الساب: صفين تجار + صف الإجمالي — طلع ' + r2.rows);
  ok(!/1000009|Not Mine/.test(r2.text), 'عميل الشركة مش ظاهر في قايمة السيل أوت');
  ok(!/1000009|Not Mine/.test(r2.matrix), 'عميل الشركة مش ظاهر في جدول الإجمالي');
  ok(!/1000009/.test(r2.filterOpts), 'فلتر التاجر في الإجمالي فيه تجاري بس');
  ok(/مش من أكوادك/.test(r2.warn), 'فيه تنبيه بيقول إن عملاء تانيين اتخفوا');
  ok(/2/.test(r2.kpis), 'KPI التجار = 2');

  // ---- 3) من غير لستة تجارة: بيرجع لأكواد عملاء البرنامج ----
  await p.evaluate(() => localStorage.setItem('erp_settings', JSON.stringify({})));
  await p.goto(BASE + '/sap-accounts.html', { waitUntil: 'networkidle2' });
  await (await p.$('#file')).uploadFile(SOA_FIX);
  await sleep(2500);
  const r3 = await p.evaluate(() => ({
    rows: document.querySelectorAll('#matchBody tr').length,
    text: document.getElementById('matchBody').innerText,
  }));
  ok(r3.rows === 2, 'من غير لستة تجارة: لسه صفين بس (أكواد عملاء البرنامج) — طلع ' + r3.rows);
  ok(!/1000009|Not Mine/.test(r3.text), 'من غير لستة تجارة: حساب الشركة لسه متخفي');

  // ---- 4) صفحات تانية بتفتح من غير أخطاء ----
  for (const pg of ['index.html', 'sellout.html', 'sap-accounts.html', 'customers.html', 'reports.html']) {
    await p.goto(BASE + '/' + pg, { waitUntil: 'networkidle2' });
    await sleep(400);
  }
  ok(errs.length === 0, 'مفيش أخطاء كونسول: ' + errs.slice(0, 5).join(' | '));

  console.log('\npass ' + pass + ' / fail ' + fail);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
