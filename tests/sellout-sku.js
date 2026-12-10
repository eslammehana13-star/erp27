// صفحة سيل أوت: كود الصنف لازم يظهر جنب الوصف في رسم «القيمة التقديرية حسب الصنف»، والأرقام زي ما هي.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1100 });
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 140)));

  await p.goto(BASE + '/sellout.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => {
    const now = new Date().toISOString();
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', createdAt: now, name: 'El Zyady', code: '8200100022', payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 0, discountRate: 0, checkDays: 0, phone: '', changeLog: [] },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', createdAt: now, name: 'Freestanding Gas Range Cooker - Series 8, Black - 90 cm', sku: 'BGS412234', category: 'MDA | بوتاجازات', unit: 'قطعة', basePrice: 24999 },
      { id: 'p2', createdAt: now, name: 'غسالة اطباق 60 سم 14 فرد - ستانلس ستيل', sku: 'DWF6014', category: 'MDA | غسالات اطباق', unit: 'قطعة', basePrice: 18999 },
    ]));
    localStorage.setItem('erp_sellout', JSON.stringify([
      { id: 's1', type: 'add', date: '2026-12-02', cc: '8200100022', code: 'BGS412234', qty: 6, promoter: 'سامي' },
      { id: 's2', type: 'add', date: '2026-12-05', cc: '8200100022', code: 'DWF6014', qty: 4, promoter: 'سامي' },
      { id: 's3', type: 'add', date: '2026-12-08', cc: '8200100022', code: 'BGS412234', qty: 3, promoter: 'سامي' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100022'] }));
  });
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(800);

  // نفتح تفاصيل التاجر
  const opened = await p.evaluate(() => {
    const sel = document.getElementById('dealerSel');
    const opt = [...sel.options].find((o) => o.value);
    if (!opt) return false;
    sel.value = opt.value;
    sel.dispatchEvent(new Event('change'));
    return true;
  });
  ok(opened, 'اتفتحت تفاصيل تاجر');
  await sleep(1200);

  const res = await p.evaluate(() => {
    const labels = [...document.querySelectorAll('#merchantItemChart .chart-name')].map((e) => e.textContent.trim());
    const rows = [...document.querySelectorAll('#dItems tbody tr')].map((tr) => {
      const td = [...tr.children].map((x) => x.textContent.trim());
      return { code: td[0], name: td[1], value: td[5] };
    });
    return { labels, rows };
  });

  ok(res.labels.length > 0, `الرسم فيه ${res.labels.length} صنف`);
  ok(res.rows.length > 0, `جدول الأصناف فيه ${res.rows.length} صف`);
  const codes = res.rows.map((r) => r.code);
  const missing = res.labels.filter((l) => !codes.some((c) => l.startsWith(c)));
  ok(missing.length === 0, 'كل سطر في الرسم بيبدأ بكود الصنف' + (missing.length ? ' → ناقص: ' + missing.join(' | ') : ''));
  ok(res.labels.every((l) => / — /.test(l)), 'الكود والوصف الاتنين ظاهرين في نفس السطر');
  const sample = res.labels[0] || '';
  ok(/^(BGS412234|DWF6014) — /.test(sample), 'شكل السطر: ' + sample);

  // الأرقام ما اتغيّرتش: قيم الرسم = عمود «قيمة تقديرية» في الجدول
  const vals = await p.evaluate(() => {
    const chart = [...document.querySelectorAll('#merchantItemChart .chart-value')].map((e) => e.textContent.trim());
    const rows = [...document.querySelectorAll('#dItems tbody tr')].map((tr) => tr.children[5].textContent.trim());
    return { chart, rows };
  });
  ok(vals.chart.every((v) => vals.rows.includes(v)), 'قيم الرسم مطابقة لعمود القيمة التقديرية (' + vals.chart.join(' / ') + ')');
  ok(errs.length === 0, 'مفيش أخطاء JS' + (errs.length ? ': ' + errs[0] : ''));

  await p.screenshot({ path: '/tmp/sellout-sku.png', fullPage: false });
  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
