// كشف الحساب: لازم يعرض ملاحظات/نص حركة الساب ومدة الائتمان (الاستحقاق − تاريخ المستند) لكل فاتورة،
// ومعاها ملاحظات حركات البرنامج. ولو السطر مفيهوش استحقاق في الساب بيرجع لمدة العميل.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 1000 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { errs.push('DIALOG ' + d.message()); await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', createdAt: now, name: 'تاجر ألفا', code: '8200100014', category: 'تجارة', payType: 'credit', checkDays: 30, openingBalance: 0, changeLog: [] },
    ]));
    // كشف الساب المحفوظ: فاتورة FS90 استحقاقها 60 يوم، وفاتورة عادية استحقاقها 30، وتحصيل
    localStorage.setItem('erp_sap_statements', JSON.stringify([{
      id: 'sap_8200100014', customerId: 'c1', account: '8200100014', sapName: 'ALPHA TRADING', asOf: '2026-11-30', balance: 9000,
      rows: [
        { d: '2026-10-01', t: 'I', doc: '5001', ref: 'A1', a: 6000, x: 'فاتورة بوتاجاز FS90', due: '2026-11-30', adj: 0 },
        { d: '2026-10-05', t: 'I', doc: '5002', ref: 'A2', a: 3000, x: 'فاتورة شفاط', due: '2026-11-04', adj: 0 },
        { d: '2026-11-10', t: 'C', doc: '7001', ref: 'C1', a: -1000, x: 'تحصيل شيك', due: '', adj: 0 },
      ],
    }]));
    // حركة برنامج بعد تاريخ القطع مش مطلوبة هنا؛ بنختبر كشف الساب نفسه
  });

  await p.goto(BASE + '/statement.html', { waitUntil: 'networkidle2' });
  await sleep(900);

  const r = await p.evaluate(() => {
    const rows = [...document.querySelectorAll('#sheet tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.trim()));
    return { rows, head: [...document.querySelectorAll('#sheet thead th')].map((th) => th.innerText.trim()), text: document.getElementById('sheet').innerText };
  });
  ok(r.head.includes('الاستحقاق') && r.head.includes('ملاحظات'), 'الكشف فيه عمودين: الاستحقاق وملاحظات', r.head);
  const inv1 = r.rows.find((x) => x[2] === '5001') || [];
  const inv2 = r.rows.find((x) => x[2] === '5002') || [];
  ok(/60 يوم/.test(inv1[4] || ''), 'فاتورة البوتاجاز FS90 مكتوب عليها 60 يوم', inv1[4]);
  ok(/30 يوم/.test(inv2[4] || ''), 'الفاتورة العادية مكتوب عليها 30 يوم', inv2[4]);
  ok(/بوتاجاز/.test(inv1[5] || ''), 'نص حركة الساب (الملاحظة) ظاهر جنب الفاتورة', inv1[5]);
  ok(/تحصيل شيك/.test((r.rows.find((x) => x[2] === '7001') || [])[5] || ''), 'ملاحظة التحصيل ظاهرة', (r.rows.find((x) => x[2] === '7001') || [])[5]);
  ok(errs.length === 0, 'مفيش أخطاء كونسول', errs.slice(0, 3));

  console.log('\npass ' + pass + ' / fail ' + fail);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
