// الساعة 00:30 بتوقيت مصر (22:30 UTC ليلة فاتت): كل صفحة بتكتب «النهاردة» من التقويم المحلي مش من UTC.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const SHOT = process.env.SHOT || '';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FIXED = Date.parse('2026-12-10T22:30:00Z'); // 00:30 يوم 11 ديسمبر في القاهرة (UTC+2)

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 900 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.evaluateOnNewDocument((fixed) => {
    const Real = Date;
    class FakeDate extends Real {
      constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
      static now() { return fixed; }
    }
    window.Date = FakeDate;
  }, FIXED);
  await p.emulateTimezone('Africa/Cairo');

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  const gap = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    return { helper: m.localToday(), utc: new Date().toISOString().slice(0, 10), clock: new Date().toString() };
  });
  ok(gap.helper === '2026-12-11', 'مساعد التاريخ الوحيد بيقرا 2026-12-11 (النهاردة محليًا)', gap);
  ok(gap.utc === '2026-12-10', 'بينما UTC لسه 2026-12-10 — ده الفرق اللي كان بيغلط الصفحات', gap);

  // فاتورة: خانة تاريخ التسليم في شاشة المزامنة
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const inv = await p.evaluate(() => { const el = document.getElementById('syncDelDate'); return el ? el.value : null; });
  ok(inv === '2026-12-11', 'invoices.html: خانة تاريخ التسليم = 2026-12-11 مش 2026-12-10', inv);
  if (SHOT) await p.screenshot({ path: SHOT });

  // الشيكات: تاريخ الإغلاق الافتراضي (لو موجود في الصفحة) + قراءة النهاردة من الصفحة
  await p.goto(BASE + '/checks.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const ck = await p.evaluate(() => [...document.querySelectorAll('input[type="date"]')].map((i) => i.value).filter(Boolean));
  ok(ck.every((v) => v !== '2026-12-10'), 'checks.html: مفيش خانة تاريخ متعبّية بـ2026-12-10', ck);

  // صفحة التقادم/الكشف بتقرا النهاردة من نفس المساعد
  for (const page of ['statement.html', 'targets.html', 'targets-month.html', 'dealer-stock.html', 'promos.html', 'sap-accounts.html', 'reports.html', 'inventory.html', 'manager.html']) {
    await p.goto(BASE + '/' + page, { waitUntil: 'domcontentloaded' }); await sleep(700);
    const r = await p.evaluate(async () => {
      const m = await import('/erp-data-layer.js?v=rz1');
      return { helper: m.localToday() };
    });
    ok(r.helper === '2026-12-11', page + ': النهاردة محليًا 2026-12-11', r);
  }

  ok(errs.length === 0, 'مافيش أخطاء في أي صفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
