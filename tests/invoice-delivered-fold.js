// قسم «اتسلّم» في صفحة الفواتير: زرار جنب الفاتورة بينقلها تحت خالص، اللي لسه عليه بيفضل فوق،
// والوضع محفوظ بعد الريفريش، وينفع ترجّعها. النقل عرض بس — حالة الطلبية وأرقامها ما بتتغيّرش.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 1000 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });

  // كل حوارات التأكيد بتتقبل، إلا اللي الاختبار بيقول عليها dismiss
  let dialogMode = 'accept', dialogText = '';
  p.on('dialog', async (d) => { dialogText = d.message(); if (dialogMode === 'dismiss') await d.dismiss(); else await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    const day = '2026-12-10';
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', createdAt: now, name: 'تاجر ألفا', code: '8200100014', category: 'تجارة', payType: 'credit', creditLimit: 2000000, discountRate: 10, checkDays: 60, openingBalance: 0, changeLog: [] },
      { id: 'c2', createdAt: now, name: 'تاجر بيتا', code: '8200100021', category: 'تجارة', payType: 'credit', creditLimit: 1000000, discountRate: 7, checkDays: 30, openingBalance: 0, changeLog: [] },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', createdAt: now, name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'MDA | بوتاجازات', unit: 'قطعة' },
    ]));
    const mk = (id, inv, cust, status, total) => ({
      id, createdAt: now, customerId: cust, date: day, invoiceNo: inv, orderNumber: '', status, discountRate: 0, total,
      items: [{ productId: 'p1', qty: 1, unitPrice: total, status, deliveredAt: status === 'delivered' ? day : null }],
    });
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      mk('o1', '501', 'c1', 'delivered', 1000),
      mk('o2', '502', 'c1', 'delivered', 2000),
      mk('o3', '503', 'c2', 'release', 3000),
      mk('o4', '504', 'c2', 'unconfirmed', 4000),
      mk('o5', '505', 'c1', 'confirmed', 5000),
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014', '8200100021'] }));
  });

  const state = () => p.evaluate(() => {
    const tb = document.getElementById('ordersTable');
    const rows = [...tb.querySelectorAll('tr')];
    const sep = tb.querySelector('tr.filed-sep');
    const isSep = (tr) => tr.classList.contains('filed-sep');
    const invOf = (tr) => { const i = tr.querySelector('.inv-number-input'); return i ? i.value : (isSep(tr) ? '(اتسلّم)' : '?'); };
    const filedRows = rows.filter((tr) => tr.classList.contains('filed-row'));
    return {
      top: rows.filter((tr) => !isSep(tr) && !tr.classList.contains('filed-row')).map(invOf),
      filedVisible: filedRows.map(invOf),
      sep: sep ? sep.innerText.replace(/\s+/g, ' ').trim() : null,
      sepHasDown: sep ? !!sep.querySelector('svg') : false,
      fileBtns: tb.querySelectorAll('[data-file-delivered]').length,
      unfileBtns: tb.querySelectorAll('[data-unfile-delivered]').length,
      chipAll: (document.getElementById('ordFilters').innerText.match(/الكل \((\d+)\)/) || [])[1],
      stored: JSON.parse(localStorage.getItem('erp_sales_orders') || '[]').map((o) => ({ id: o.id, status: o.status, total: o.total, filed: !!o.filedDeliveredAt })),
    };
  });
  const clickFile = (id) => p.evaluate((id) => document.querySelector(`[data-file-delivered="${id}"]`).click(), id);
  const clickUnfile = (id) => p.evaluate((id) => document.querySelector(`[data-unfile-delivered="${id}"]`).click(), id);
  const toggleFiled = () => p.evaluate(() => document.querySelector('#filedToggle').click());

  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await sleep(1200);

  // 1) البداية: كله فوق، مفيش قسم اتسلّم
  let s = await state();
  ok(s.top.length === 5, 'البداية: الخمس فواتير فوق', s.top);
  ok(s.sep === null, 'البداية: مفيش قسم اتسلّم', s.sep);
  ok(s.fileBtns === 5, 'كل صف ليه زرار «اتسلّم»', s.fileBtns);
  ok(s.chipAll === '5', 'عداد «الكل» = 5', s.chipAll);

  // 2) زرار اتسلّم على فاتورة مسلَّمة: بتنزل تحت من غير سؤال
  dialogText = '';
  await clickFile('o1');
  await sleep(500);
  s = await state();
  ok(!s.top.includes('501'), 'الفاتورة 501 خرجت من فوق', s.top);
  ok(s.top.length === 4, 'فضل 4 فوق', s.top);
  ok(s.sep && s.sep.includes('اتسلّم (1)'), 'الفاصل بيقول اتسلّم (1)', s.sep);
  ok(s.filedVisible.length === 0, 'القسم مقفول افتراضياً', s.filedVisible);
  ok(dialogText === '', 'مفيش سؤال على فاتورة حالتها تم التسليم', dialogText);
  ok(s.chipAll === '4', 'عداد «الكل» بقى 4', s.chipAll);
  ok(s.stored.find((o) => o.id === 'o1').filed === true, 'الوضع اتخزن على الفاتورة');
  ok(s.stored.find((o) => o.id === 'o1').status === 'delivered', 'الحالة ما اتغيّرتش', s.stored.find((o) => o.id === 'o1'));

  // 3) محفوظ بعد الريفريش
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(1200);
  s = await state();
  ok(s.top.length === 4 && !s.top.includes('501'), 'بعد الريفريش: 501 لسه تحت', s.top);
  ok(s.sep && s.sep.includes('اتسلّم (1)'), 'بعد الريفريش: الفاصل موجود', s.sep);

  // 4) فتح القسم وترجيع الفاتورة
  await toggleFiled();
  await sleep(400);
  s = await state();
  ok(s.filedVisible.includes('501'), 'القسم فتح و501 ظاهرة تحت', s.filedVisible);
  ok(s.unfileBtns === 1, 'فيها زرار رجّعها', s.unfileBtns);
  await clickUnfile('o1');
  await sleep(500);
  s = await state();
  ok(s.top.includes('501'), '501 رجعت فوق', s.top);
  ok(s.sep === null, 'القسم اختفى بعد ما فضى', s.sep);
  ok(s.stored.find((o) => o.id === 'o1').filed === false, 'العلامة اتشالت من التخزين');

  // 5) فاتورة لسه مش مسلَّمة: بتسأل، والقبول بينقلها من غير ما يغيّر حالتها أو أرقامها
  dialogMode = 'accept';
  dialogText = '';
  await clickFile('o3');
  await sleep(500);
  s = await state();
  ok(/صرف/.test(dialogText) && /مش «تم التسليم»/.test(dialogText), 'في سؤال بيوضّح إنها لسه مش مسلَّمة', dialogText);
  ok(!s.top.includes('503') && s.sep && s.sep.includes('اتسلّم (1)'), '503 نزلت تحت بعد القبول', s.top);
  const o3 = s.stored.find((o) => o.id === 'o3');
  ok(o3.status === 'release', 'حالة 503 ما اتغيّرتش (صرف)', o3.status);
  ok(o3.total === 3000, 'إجمالي 503 ما اتغيّرش', o3.total);

  // 6) رفض السؤال: الفاتورة بتفضل فوق
  dialogMode = 'dismiss';
  dialogText = '';
  await clickFile('o4');
  await sleep(500);
  s = await state();
  ok(s.top.includes('504'), '504 فضلت فوق بعد الرفض', s.top);
  ok(s.stored.find((o) => o.id === 'o4').filed === false, '504 ما اتخزنتش كمسلَّمة');
  dialogMode = 'accept';

  // 6ب) القسم مقفول تاني — البحث لوحده لازم يفتحه
  await toggleFiled();
  await sleep(400);
  s = await state();
  ok(s.sep && s.filedVisible.length === 0, 'القسم اتقفل تاني', s.filedVisible);

  // 7) البحث (باسم العميل) بيلاقي الفاتورة اللي تحت
  await p.evaluate(() => { const i = document.getElementById('orderSearch'); i.value = 'بيتا'; i.dispatchEvent(new Event('input')); });
  await sleep(500);
  s = await state();
  ok(s.sep && s.sep.includes('اتسلّم (1)'), 'البحث بيعرض قسم اتسلّم', s.sep);
  ok(s.filedVisible.includes('503'), 'البحث بيلاقي 503 جوه القسم', s.filedVisible);

  // 8) البحث برقم عميل مش موجود: القسم بيختفي مع باقي الجدول
  await p.evaluate(() => { const i = document.getElementById('orderSearch'); i.value = 'مفيش'; i.dispatchEvent(new Event('input')); });
  await sleep(400);
  s = await state();
  ok(s.sep === null && s.top.length === 0, 'مفيش نتايج: الجدول فاضي ومفيش قسم', s);

  // 9) أثناء البحث: الفاصل ثابت من غير زرار، والحالة ما بتتقلبش
  const search = (q) => p.evaluate((q) => { const i = document.getElementById('orderSearch'); i.value = q; i.dispatchEvent(new Event('input')); }, q);
  s = await state();
  if (s.filedVisible.length) { await toggleFiled(); await sleep(400); }   // نقفل القسم الأول
  await search('بيتا');
  await sleep(400);
  const whileSearch = await p.evaluate(() => ({
    hasToggle: !!document.querySelector('#filedToggle'),
    filed: [...document.querySelectorAll('#ordersTable tr.filed-row .inv-number-input')].map((i) => i.value),
  }));
  ok(whileSearch.hasToggle === false, 'وقت البحث مفيش زرار فتح/قفل في الفاصل', whileSearch);
  ok(whileSearch.filed.includes('503'), 'وقت البحث القسم مفتوح لوحده', whileSearch.filed);
  await search('');
  await sleep(400);
  s = await state();
  ok(s.sep && s.filedVisible.length === 0, 'بعد مسح البحث القسم رجع مقفول زي ما كان', s.filedVisible);

  // 10) تغيير الحالة لحالة مش مسلَّمة بيرجّع الفاتورة فوق لوحدها
  await toggleFiled();
  await sleep(400);
  await p.evaluate(() => { const sel = document.querySelector('[data-order-status="o3"]'); sel.value = 'confirmed'; sel.dispatchEvent(new Event('change')); });
  await sleep(700);
  s = await state();
  ok(s.top.includes('503'), '503 رجعت فوق لما حالتها اتغيّرت لمؤكد', s.top);
  ok(s.sep === null, 'قسم اتسلّم اختفى بعد الرجوع', s.sep);
  ok(s.stored.find((o) => o.id === 'o3').filed === false, 'العلامة اتشالت لوحدها مع تغيير الحالة');

  // 11) التأكيد بيقول إن عليها كميات مؤجلة وائتمان بوتاجاز ما اتحصّلش
  await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const o = all.find((x) => x.id === 'o5');
    o.deferred = true; o.cookerCredit = true; o.creditSettled = false;
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
  });
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(1000);
  dialogMode = 'dismiss';
  dialogText = '';
  await clickFile('o5');
  await sleep(400);
  ok(/مؤجلة/.test(dialogText), 'التأكيد بيذكر الكميات المؤجلة', dialogText);
  ok(/بوتاجاز/.test(dialogText), 'التأكيد بيذكر ائتمان البوتاجاز', dialogText);
  dialogMode = 'accept';
  await clickFile('o5');
  await sleep(500);
  s = await state();
  ok(s.sep && /عليها حاجة/.test(s.sep), 'الفاصل بيقول فيه فواتير عليها حاجة', s.sep);

  // 11ب) البادج بيعدّ الشغل المفتوح بس (مؤجل/ائتمان) — فاتورة حالتها مش مسلَّمة ما بتزوّدش الرقم
  const badgeBefore = (s.sep.match(/(\d+) عليها حاجة/) || [])[1];
  await clickFile('o1');   // o1 حالتها confirmed → هيسأل، بنقبل
  await sleep(500);
  s = await state();
  const badgeAfter = (s.sep.match(/(\d+) عليها حاجة/) || [])[1];
  ok(badgeBefore === badgeAfter, 'البادج ما زادش بفاتورة حالتها مش مسلَّمة بس', { badgeBefore, badgeAfter, sep: s.sep });
  await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const o = all.find((x) => x.id === 'o1');
    o.filedDeliveredAt = null; localStorage.setItem('erp_sales_orders', JSON.stringify(all));
  });
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(900);

  // 12) القسم مرتب بالأحدث نقلًا
  await clickFile('o1');
  await sleep(400);
  await clickFile('o2');
  await sleep(500);
  s = await state();
  if (!s.filedVisible.length) { await toggleFiled(); await sleep(400); s = await state(); }
  ok(JSON.stringify(s.filedVisible) === JSON.stringify(['502', '501', '505']), 'آخر فاتورة اتنقلت هي أول واحدة في القسم', s.filedVisible);

  // 11) مفيش أخطاء في الكونسول
  ok(errs.length === 0, 'مفيش أخطاء في الصفحة', errs);

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
