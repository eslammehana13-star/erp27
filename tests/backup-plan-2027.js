// خطة 2027 (erp_target_2027) لازم تكون جوه النسخة الاحتياطية وترجع مع الاستعادة.
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

const plan = (pct) => ({
  v: 2, year: 2027,
  familyTotals: [1537, 388, 340, 499, 978, 1348],
  monthTotals: [764, 305, 713, 305, 255, 458, 407, 407, 458, 254, 560, 204],
  matrix: [[231, 92, 215, 92, 78, 138, 123, 123, 138, 77, 169, 61],
           [59, 23, 54, 23, 19, 35, 31, 31, 35, 19, 43, 16],
           [50, 22, 47, 21, 17, 30, 26, 26, 30, 19, 36, 16],
           [74, 29, 69, 30, 25, 47, 42, 42, 44, 24, 54, 19],
           [147, 58, 139, 58, 49, 87, 77, 77, 90, 48, 110, 38],
           [203, 81, 189, 81, 67, 121, 108, 108, 121, 67, 148, 54]],
  mapping: {}, guard: { maxGrowthPct: pct }, starters: {}, tradeOnly: true, updatedAt: null,
});

(async () => {
  const b = await pp.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => await d.accept());
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });

  const res = await p.evaluate(async (mk) => {
    const m = await import('./erp-data-layer.js');
    const plan = eval('(' + mk + ')');
    localStorage.clear();
    // الحد الأدنى اللي أي نسخة لازم تحتويه (عملاء/أصناف/فواتير) عشان الاستعادة تعدّي
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'المملوك', code: '8200100014', createdAt: '2026-11-01T10:00:00.000Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: '2026-11-01T10:00:00.000Z', name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400 }]));
    localStorage.setItem('erp_sales_orders', JSON.stringify([{ id: 'o1', createdAt: '2026-12-01T10:00:00.000Z', customerId: 'c1', date: '2026-12-01', invoiceNo: '1', status: 'confirmed', discountRate: 0, total: 0, items: [] }]));
    localStorage.setItem('erp_target_2027', JSON.stringify(plan(40)));
    const dump = m.exportAllData();
    const inDump = dump.erp_target_2027 ? { year: dump.erp_target_2027.year, guard: dump.erp_target_2027.guard } : null;
    // نغيّر الخطة بعدين نرجّع النسخة: لازم ترجع زي ما كانت في الملف
    localStorage.setItem('erp_target_2027', JSON.stringify(plan(99)));
    window.confirm = () => true;
    const restored = m.importBackup(dump);
    const after = JSON.parse(localStorage.getItem('erp_target_2027'));
    // نسخة فيها الخطة كجدول بدل كائن: لازم تترفض
    const bad = JSON.parse(JSON.stringify(dump));
    bad.erp_target_2027 = [1, 2, 3];
    let badErr = '';
    try { m.importBackup(bad); } catch (e) { badErr = String(e.message || e); }
    return { inDump, restored, guardAfter: after.guard.maxGrowthPct, keys: Object.keys(dump).includes('erp_target_2027'), badErr };
  }, plan.toString());

  ok(res.keys && res.inDump && res.inDump.year === 2027 && res.inDump.guard.maxGrowthPct === 40, 'خطة 2027 داخلة في النسخة الاحتياطية', res);
  ok(res.restored === true && res.guardAfter === 40, 'الاستعادة بترجّع خطة 2027 زي ما كانت في الملف', res);
  ok(/المفروض كائن/.test(res.badErr), 'نسخة فيها الخطة كجدول بدل كائن بتترفض', res);
  // نسخة قديمة من غير خطة 2027: لازم تسأل صراحةً قبل ما تشيلها، ولو رفض المستخدم مفيش حاجة تتغيّر
  const legacy = await p.evaluate(async (mk) => {
    const m = await import('./erp-data-layer.js');
    const plan = eval('(' + mk + ')');
    localStorage.setItem('erp_target_2027', JSON.stringify(plan(40)));
    const dump = m.exportAllData();
    delete dump.erp_target_2027;
    const msgs = [];
    window.confirm = (msg) => { msgs.push(String(msg)); return true; };
    const ok1 = m.importBackup(dump);
    const gone = localStorage.getItem('erp_target_2027') === null;
    // ولو رفض المستخدم في السؤال التاني: مفيش أي تغيير
    localStorage.setItem('erp_target_2027', JSON.stringify(plan(40)));
    let asked = 0;
    window.confirm = (msg) => { asked += 1; msgs.push(String(msg)); return asked === 1; };
    const ok2 = m.importBackup(dump);
    const kept = JSON.parse(localStorage.getItem('erp_target_2027') || 'null');
    return { ok1, gone, warned: msgs.some((x) => x.includes('خطة 2027')), ok2, kept: kept && kept.guard && kept.guard.maxGrowthPct };
  }, plan.toString());
  ok(legacy.ok1 === true && legacy.gone && legacy.warned, 'نسخة من غير خطة 2027: بتسأل صراحةً قبل شيلها', legacy);
  ok(legacy.ok2 === false && legacy.kept === 40, 'ولو المستخدم رفض: الخطة الحالية زي ما هي', legacy);

  // الرفض ذرّي: نسخة غير صالحة ما تسيبش الداتا نصها جديد ونصها قديم
  const atomic = await p.evaluate(async (mk) => {
    const m = await import('./erp-data-layer.js');
    const plan = eval('(' + mk + ')');
    localStorage.setItem('erp_target_2027', JSON.stringify(plan(40)));
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c9', name: 'قبل', code: '1', createdAt: '2026-11-01T10:00:00.000Z' }]));
    const before = localStorage.getItem('erp_customers');
    const dump = m.exportAllData();
    dump.erp_target_2027 = [1, 2, 3];
    dump.erp_customers = [{ id: 'c8', name: 'بعد', code: '2', createdAt: '2026-11-01T10:00:00.000Z' }];   // مصفوفة سليمة: الرفض لازم يكون بسبب الخطة بس
    window.confirm = () => true;
    let err = '';
    try { m.importBackup(dump); } catch (e) { err = String(e.message || e); }
    const after = localStorage.getItem('erp_customers');
    const g = JSON.parse(localStorage.getItem('erp_target_2027') || '{}');
    return { err, sameCustomers: after === before, guard: g.guard && g.guard.maxGrowthPct };
  }, plan.toString());
  ok(/خطة 2027/.test(atomic.err) && atomic.sameCustomers && atomic.guard === 40, 'الرفض بسبب الخطة بس، وذرّي: مفيش أي كتابة قبل التحقق', atomic);

  // خطة ناقصة/غريبة في التخزين: صفحة التارجت ما تقعش وترجع للقيم الافتراضية
  await p.evaluate(() => { localStorage.setItem('erp_target_2027', JSON.stringify({ v: 2, year: 2027 })); });
  errs.length = 0;
  await p.goto(BASE + '/targets.html', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 800));
  const page = await p.evaluate(() => ({
    // 1537 = إجمالي بوتاجازات 90 في الخطة الافتراضية — رقم فعلي من الخطة مش عنوان
    showsDefault: document.body.innerText.replace(/,/g, '').includes('1537'),
    storedStillJunk: (localStorage.getItem('erp_target_2027') || '').includes('"v":2') && !(localStorage.getItem('erp_target_2027') || '').includes('matrix'),
    len: document.body.innerText.length,
  }));
  ok(page.showsDefault && page.storedStillJunk && !errs.length, 'خطة ناقصة في التخزين: الصفحة بتعرض أرقام الخطة الافتراضية وما بتكتبش فوق التخزين', { page, errs });

  ok(!errs.length, 'مفيش أخطاء JS', errs);
  await b.close();
  console.log((fail ? 'FAILURES' : 'ALL PASS') + ` — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
