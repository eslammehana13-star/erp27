// الاستعادة: تحقق صارم، منع المسح الصامت، نسخة أمان إجبارية، ورجوع متحقَّق منه لو الكتابة فشلت.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  p.on('dialog', (d) => d.accept()); // تأكيدات الاستعادة
  await p.goto(BASE + '/backup.html', { waitUntil: 'networkidle2' });

  // 1) ملفات بايظة لازم تترفض قبل أي كتابة
  const bad = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    localStorage.clear();
    m.initStorage();
    m.saveTable('erp_customers', [{ id: 'c1', name: 'تاجر', code: 'D1', category: 'تجارة' }]);
    m.saveTable('erp_products', [{ id: 'p1', name: 'صنف', sku: 'S1' }]);
    const before = localStorage.getItem('erp_customers');
    const out = [];
    const tryIt = (label, data) => {
      try { m.importBackup(data); out.push([label, 'قبل', '']); }
      catch (e) { out.push([label, 'رفض', e.message]); }
      out.push([label + ' (البيانات زي ما هي)', localStorage.getItem('erp_customers') === before ? 'سليمة' : 'اتغيّرت', '']);
    };
    tryIt('null في جدول', { _format: 2, erp_customers: null, erp_products: [], erp_sales_orders: [] });
    tryIt('نص بدل جدول', { _format: 2, erp_customers: 'hello', erp_products: [], erp_sales_orders: [] });
    tryIt('كائن بدل جدول', { _format: 2, erp_customers: { a: 1 }, erp_products: [], erp_sales_orders: [] });
    tryIt('مفتاح واحد معروف', { erp_settings: {} });
    tryIt('نسخة ناقصة (من غير فواتير)', { _format: 2, erp_customers: [], erp_products: [] });
    tryIt('كائن مش JSON صالح', { _format: 2, erp_customers: [], erp_products: [], erp_sales_orders: [], erp_sap_sellout: [] });
    return out;
  });
  const pairs = {};
  for (let i = 0; i < bad.length; i += 2) pairs[bad[i][0]] = bad[i][1];
  for (const [k, v] of Object.entries(pairs)) ok(v === 'رفض', 'بيترفض: ' + k);
  ok(bad.filter((r) => r[1] === 'اتغيّرت').length === 0, 'مفيش بيانات اتغيّرت في أي محاولة مرفوضة');

  // 2) لو نسخة الأمان مش نزلت، الاستعادة بتتلغي قبل أي كتابة
  const noSafety = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const dump = m.exportAllData();
    const before = localStorage.getItem('erp_customers');
    const realCreate = URL.createObjectURL;
    URL.createObjectURL = () => { throw new Error('blocked'); };
    let msg = '';
    try { m.importBackup(dump); } catch (e) { msg = e.message; }
    URL.createObjectURL = realCreate;
    return { msg, same: localStorage.getItem('erp_customers') === before };
  });
  ok(/نسخة الأمان/.test(noSafety.msg) && noSafety.same, 'نسخة الأمان إجبارية: ' + noSafety.msg);

  // 3) فشل الكتابة في النص: لازم يرجّع كل حاجة ويتأكد، والرسالة تقول إن البيانات رجعت
  const rollback = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    localStorage.clear();
    m.initStorage();
    m.saveTable('erp_customers', [{ id: 'c1', name: 'تاجر قديم', code: 'D1', category: 'تجارة' }]);
    m.saveTable('erp_products', [{ id: 'p1', name: 'صنف قديم', sku: 'S1' }]);
    const snapshot = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('erp_')) snapshot[k] = localStorage.getItem(k); }
    const dump = { _format: 2 };
    Object.keys(snapshot).forEach((k) => { try { dump[k] = JSON.parse(snapshot[k]); } catch (e) { dump[k] = snapshot[k]; } });
    dump.erp_customers = [{ id: 'c1', name: 'تاجر جديد', code: 'D1', category: 'تجارة' }];
    dump.erp_products = [{ id: 'p1', name: 'صنف جديد', sku: 'S1' }];

    const real = Storage.prototype.setItem;
    let n = 0;
    Storage.prototype.setItem = function (k, v) {
      if (k.startsWith('erp_') && k.indexOf('erp_backup') !== 0 && k !== 'erp_last_backup_at') {
        n++;
        if (n === 3) throw new DOMException('quota', 'QuotaExceededError');
      }
      return real.call(this, k, v);
    };
    let msg = '';
    try { m.importBackup(dump); } catch (e) { msg = e.message; }
    Storage.prototype.setItem = real;
    const after = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('erp_')) after[k] = localStorage.getItem(k); }
    const same = Object.keys(snapshot).every((k) => after[k] === snapshot[k]);
    return { msg, same, customers: JSON.parse(after.erp_customers || '[]')[0]?.name };
  });
  ok(rollback.same, 'الكتابة فشلت في النص → البيانات القديمة رجعت بالحرف (العملاء: ' + rollback.customers + ')');
  ok(/رجعت زي ما كانت/.test(rollback.msg), 'الرسالة بتقول الحقيقة: ' + rollback.msg);

  // 4) ملف «ما قبل التحديث» القديم (شكله ملفوف وبيقيم نصية) بيتقبل
  const legacy = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    localStorage.clear();
    m.initStorage();
    const wrapped = { takenAt: '2026-12-06T00:00:00Z', stamp: '20261206', data: {
      erp_customers: JSON.stringify([{ id: 'c1', name: 'تاجر من النسخة القديمة', code: 'D1', category: 'تجارة' }]),
      erp_products: JSON.stringify([{ id: 'p1', name: 'صنف', sku: 'S1' }]),
      erp_sales_orders: JSON.stringify([]),
      erp_settings: JSON.stringify({ tradeDealers: ['D1'] }),
    } };
    const r = m.importBackup(wrapped);
    return { r, cust: m.getAll('erp_customers')[0]?.name, trade: (m.getSetting('tradeDealers', []) || []).join(',') };
  });
  ok(legacy.r === true && legacy.cust === 'تاجر من النسخة القديمة', 'النسخة القديمة اللي من main بتستعيد صح');
  ok(legacy.trade === 'D1', 'إعدادات النسخة القديمة رجعت ككائن مش نص');

  // 5) مدخل استعادة واحد: زرار السايدبار بيفتح الصفحة، مفيش FileReader في theme.js
  const nav = await p.evaluate(async () => {
    const res = await fetch('theme.js');
    const txt = await res.text();
    return { fileReader: /FileReader/.test(txt), importCall: /importBackup\s*\(/.test(txt), toPage: /navRestore[\s\S]{0,200}backup\.html/.test(txt) };
  });
  ok(!nav.fileReader && !nav.importCall && nav.toPage, 'زرار الاستعادة في السايدبار بيفتح backup.html (مفيش استيراد تاني)');

  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
