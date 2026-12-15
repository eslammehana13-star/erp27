// كشف الحساب وتواريخ التسليم — الحالات اللي اتشخصت من شكوى «سجلت طلبية ديلفرد وما سمعتش إن عليها فلوس»:
//   ١) سطر مسلَّم من غير تاريخ تسليم  → الإصلاح: ياخد تاريخ الفاتورة، ويظهر في «مسلَّم من غير تاريخ تسليم».
//   ٢) الكشف ما يخفيش أي سطر مسلَّم    → لو التاريخ ناقص يظهر بعلامة «تاريخ ناقص» مش يختفي.
//   ٣) «تم التسليم» من غير تاريخ       → يتعبّى تاريخ اليوم أوتوماتيك، ومستحيل يتخزن فاضي.
//   ٤) حركة قبل تاريخ الرصيد الافتتاحي  → الرصيد شايلها، بس الكشف يقولها بدل ما يخبيها.
//   ٥) طلبية «تم التسليم» وأصنافها لأ    → بادج في صف الفاتورة + في كارت «حاجات محتاجة مراجعة».
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const seed = (opts = {}) => {
  localStorage.clear();
  const now = new Date().toISOString();
  localStorage.setItem('erp_customers', JSON.stringify([{
    id: 'c1', name: 'المملوك', code: '8200100014', createdAt: '2026-11-01T10:00:00.000Z', category: 'تجارة', payType: 'credit',
    creditLimit: 500000, discountRate: 0, checkDays: 30, openingBalance: 0, openingSource: 'sap', openingBalanceDate: '2026-11-30', changeLog: [] }]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: now, name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'MDA | بوتاجازات' }]));
  const item = { productId: 'p1', qty: 1, unitPrice: 11400, status: opts.itemDelivered ? 'delivered' : 'unconfirmed', deliveredAt: opts.deliveredAt === undefined ? (opts.itemDelivered ? opts.deliveryDate : null) : opts.deliveredAt };
  localStorage.setItem('erp_sales_orders', JSON.stringify([{ id: 'o1', createdAt: now, customerId: 'c1', date: opts.orderDate, invoiceNo: '900', orderNumber: '', status: opts.orderStatus, discountRate: 0, total: 11400, items: [item] }]));
  localStorage.setItem('erp_balance_entries', JSON.stringify([{ id: 'b1', customerId: 'c1', amount: 50000, date: '2026-11-30', source: 'sap', createdAt: '2026-12-07T10:00:00.000Z' }]));
  localStorage.setItem('erp_receipts', JSON.stringify(opts.noReceipt ? [] : [{ id: 'r1', customerId: 'c1', amount: 4000, method: 'cash', date: '2026-12-15T12:00:00' }]));
  const settings = { tradeDealers: ['8200100014'] };
  if (opts.skipRepair) settings.deliveredDatesRepairedV1 = { at: '2026-12-01T00:00:00.000Z', changed: 0 };
  localStorage.setItem('erp_settings', JSON.stringify(settings));
};

(async () => {
  const b = await pp.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => await d.accept());
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));

  const open = async (opts, page = 'statement.html?c=c1') => {
    await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
    await p.evaluate(seed, opts);
    await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' });
    await sleep(1200);
  };
  const preview = async () => {
    await p.evaluate(() => {
      const s = document.getElementById('stSearch'); s.value = 'المملوك'; s.dispatchEvent(new Event('input'));
      const box = document.querySelector('#stPick input[type=checkbox]'); if (box) box.click();
      document.getElementById('st_from').value = ''; document.getElementById('st_to').value = '';
      document.getElementById('stPreview').click();
    });
    await sleep(1000);
    return p.evaluate(() => ({
      rows: [...document.querySelectorAll('#stPrevBody tr')].map((tr) => tr.innerText.replace(/\s+/g, ' ').trim()),
      sum: document.getElementById('stPrevSum').innerText.replace(/\s+/g, ' '),
    }));
  };

  // ١) سطر مسلَّم بتاريخ تسليم سليم: يظهر عادي
  await open({ orderDate: '2026-12-10', orderStatus: 'delivered', itemDelivered: true, deliveryDate: '2026-12-10' });
  let r = await preview();
  ok(r.rows.some((x) => x.includes('فاتورة بيع') && x.includes('11,400')), 'فاتورة مسلَّمة بتاريخ سليم بتظهر كمديونية', r.rows);

  // ٢) سطر مسلَّم من غير تاريخ تسليم + الإصلاح متشغّل: ياخد تاريخ الفاتورة ويتعلّم للمراجعة
  await open({ orderDate: '2026-12-10', orderStatus: 'delivered', itemDelivered: true, deliveredAt: '' });
  const repaired = await p.evaluate(() => {
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'))[0];
    return { deliveredAt: o.items[0].deliveredAt, auto: !!o.items[0].deliveredAtAuto };
  });
  ok(repaired.deliveredAt === '2026-12-10', 'السطر المسلَّم من غير تاريخ خد تاريخ الفاتورة', repaired);
  ok(repaired.auto === true, 'واتعلّم إن تاريخه اتحط أوتوماتيك (للمراجعة)', repaired);
  r = await preview();
  ok(r.rows.some((x) => x.includes('فاتورة بيع')), 'وبعد الإصلاح الفاتورة بقت ظاهرة في الكشف', r.rows);
  const review = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    return m.getAutoFilledDeliveredDates().map((x) => x.invoiceNo + '|' + x.deliveredAt);
  }).catch(() => []);
  ok(review.length === 1 && review[0] === '900|2026-12-10', 'قايمة «مسلَّم من غير تاريخ تسليم» فيها الفاتورة', review);

  // ٣) الكشف ما يخفيش سطر مسلَّم حتى لو تاريخه ناقص (شبكة أمان: بيانات تدخل بعد التحميل)
  await open({ orderDate: '2026-12-10', orderStatus: 'delivered', itemDelivered: true, deliveryDate: '2026-12-10' });
  const safety = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].items[0].deliveredAt = '';
    all[0].date = '';
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const d = m.getCustomerStatementDetailed('c1', {});
    return {
      rows: d.rows.map((x) => x.type + '|' + (x.dateMissing ? 'ناقص' : 'سليم') + '|' + x.debit),
      closing: d.closing, balance: m.getCustomerBalance('c1'),
    };
  });
  ok(safety.rows.some((x) => x.startsWith('فاتورة بيع') && x.includes('ناقص')), 'سطر مسلَّم من غير أي تاريخ بيظهر بعلامة «تاريخ ناقص»', safety.rows);
  // ٣ب) نفس الحالة المشوّشة: رصيد الكشف لازم يساوي رصيد العميل (مفيش سطر بيتحسب في واحد وبيتجاهل في التاني)
  ok(Math.abs(safety.closing - safety.balance) < 0.01, 'في حالة التاريخ الناقص: رصيد الكشف = رصيد العميل', safety);

  // ٤) الإصلاح idempotent: تشغيل تاني ما بيكتبش حاجة
  const idem = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const before = localStorage.getItem('erp_sales_orders');
    const r2 = m.repairDeliveredDates();
    return { changed: r2.changed, same: localStorage.getItem('erp_sales_orders') === before };
  });
  ok(idem.changed === 0 && idem.same, 'الإصلاح تشغيل تاني ما بيعملش أي كتابة', idem);

  // ٥) تعديل التاريخ بإيد المستخدم بيشيل علامة «اتحط أوتوماتيك»، والإصلاح ما بيرجّعهاش
  const manual = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].items[0] = { ...all[0].items[0], status: 'delivered', deliveredAt: '2026-12-12', deliveredAtAuto: true };
    all[0].status = 'delivered';
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    m.setOrderItemDeliveredAt('o1', 0, '2026-12-13');
    const after = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    return { deliveredAt: after.deliveredAt, auto: !!after.deliveredAtAuto, list: m.getAutoFilledDeliveredDates().length };
  });
  ok(manual.deliveredAt === '2026-12-13' && manual.auto === false && manual.list === 0, 'تعديل التاريخ بإيد المستخدم بيشيل علامة المراجعة', manual);

  // ٦) التراجع: سطر كان ناقص فعلًا يتصلّح، والتراجع يرجّعه ناقص، ومايتصلّحش تاني لوحده
  const undo = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10';
    all[0].items = [
      { productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered', deliveredAt: '' },
      { productId: 'p2', qty: 1, unitPrice: 5000, status: 'delivered', deliveredAt: '' },
    ];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const rep = m.repairDeliveredDates();
    const afterRepair = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items.map((x) => x.deliveredAt);
    m.setOrderItemDeliveredAt('o1', 1, '2026-12-20');   // المستخدم عدّل التاني بإيده
    const r = m.undoDeliveredDatesRepair();
    const items = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items;
    const rep2 = m.repairDeliveredDates();              // تحميل جديد بعد التراجع
    const items2 = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items;
    const list = m.getAutoFilledDeliveredDates();
    return { rep: rep.changed, afterRepair, reverted: r.reverted, first: items[0].deliveredAt || '', second: items[1].deliveredAt || '', rep2: rep2.changed, firstReload: items2[0].deliveredAt || '', flags: list[0] ? { missing: !!list[0].missing, undone: !!list[0].undone } : null };
  });
  ok(undo.rep === 2 && undo.afterRepair[0] === '2026-12-10', 'الإصلاح بياخد تاريخ الفاتورة للسطر الناقص', undo);
  ok(undo.reverted === 1 && undo.first === '', 'التراجع بيرجّع السطر التلقائي ناقص زي ما كان', undo);
  ok(undo.second === '2026-12-20', 'التراجع ما بيمسحش تاريخ عدّله المستخدم بإيده', undo);
  ok(undo.rep2 === 0 && undo.firstReload === '', 'بعد التراجع الإصلاح ما بيرجعش يكتب السطر تاني', undo);
  ok(undo.flags && undo.flags.missing === false && undo.flags.undone === true, 'الطلبيه اللي ليها تاريخ: السطر بيقول «اتشال بالتراجع» مش «مفيش تاريخ»', undo);

  // ٧) طلبية مسلَّمة من غير أي تاريخ خالص: تظهر في قايمة المراجعة بدل ما تفضل مخفية
  const missing = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = ''; all[0].createdAt = ''; all[0].deliveredAt = '';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered' }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const rep = m.repairDeliveredDates();
    const list = m.getAutoFilledDeliveredDates();
    return { changed: rep.changed, n: list.length, count: list[0] && list[0].count, isMissing: !!(list[0] && list[0].missing) };
  });
  ok(missing.changed === 0 && missing.n === 1 && missing.count === 1 && missing.isMissing, 'السطر اللي مالهوش أي تاريخ بيظهر في قايمة المراجعة', missing);

  // ٧ب) فاتورة قديمة أصنافها من غير حالات وتاريخها فاضي: برضه في القايمة (نفس حساب الرصيد)
  const old = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = ''; all[0].createdAt = ''; all[0].status = '';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400 }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const list = m.getAutoFilledDeliveredDates();
    const det = m.getCustomerStatementDetailed('c1', {});
    const line = (det.rows || []).find((r) => Math.abs((r.debit || 0) - 11400) < 0.01 || Math.abs((r.value || 0) - 11400) < 0.01);
    return { n: list.length, isMissing: !!(list[0] && list[0].missing), used: (list[0] && list[0].usedDay) || '', today: m.localToday(), lineDay: (line && (line.date || line.day)) || '', closing: det.closing, balance: m.getCustomerBalance('c1') };
  });
  ok(old.n === 1 && old.isMissing && old.used === old.today, 'فاتورة قديمة من غير حالات أصناف ومن غير تاريخ بتظهر في القايمة بالتاريخ البديل', old);
  ok(!!old.lineDay && old.lineDay === old.used, 'اليوم اللي القايمة بتقوله هو نفسه اللي الكشف بيحسب بيه السطر', old);
  ok(Math.abs(old.closing - old.balance) < 0.01, 'وفي نفس الحالة رصيد الكشف = رصيد العميل', old);

  // ٧ج) إعادة اختيار «تم التسليم» من غير تاريخ: العلامة تفضل (مفيش حد راجع التاريخ)
  const restamp = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10'; all[0].createdAt = '';
    all[0].status = 'delivered';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered', deliveredAt: '2026-12-10', deliveredAtAuto: true }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    m.updateOrderItemStatus('o1', 0, 'delivered');           // من غير تاريخ
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    const stillListed = m.getAutoFilledDeliveredDates().length === 1;
    m.updateOrderItemStatus('o1', 0, 'delivered', '2026-12-11');   // بتاريخ صريح
    const it2 = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    const listedAfter = m.getAutoFilledDeliveredDates().length;
    return { keptDate: it.deliveredAt, keptFlag: !!it.deliveredAtAuto, stillListed, explicit: it2.deliveredAt, flagAfter: !!it2.deliveredAtAuto, listedAfter };
  });
  ok(restamp.keptDate === '2026-12-10' && restamp.keptFlag && restamp.stillListed, 'إعادة الختم من غير تاريخ ما بتشيلش علامة المراجعة', restamp);
  ok(restamp.explicit === '2026-12-11' && !restamp.flagAfter && restamp.listedAfter === 0, 'الختم بتاريخ صريح بيخرج السطر من قايمة المراجعة', restamp);

  // ٧ج٢) إعادة الختم على سطر عليه علامة تراجع وتاريخه فاضي: العلامة تتشال ويتحط النهاردة
  const restamp2 = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].deliveredAt = '';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered', deliveredAtNoAuto: true }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    m.updateOrderItemStatus('o1', 0, 'delivered');   // من غير تاريخ ومافيش تاريخ محفوظ
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    return { date: it.deliveredAt || '', noAuto: !!it.deliveredAtNoAuto, auto: !!it.deliveredAtAuto, today: m.localToday() };
  });
  ok(restamp2.date === restamp2.today && restamp2.noAuto === false, 'إعادة الختم من غير تاريخ على سطر تاريخه فاضي: النهاردة والعلامة اتشالت', restamp2);

  // ٧د) فاتورة ٣ أصناف: واحد أوتوماتيك بس → العدد والقيمة والتاريخ بتاع السطر ده
  const multi = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10'; all[0].createdAt = ''; all[0].status = 'delivered'; all[0].deliveredAt = '';
    all[0].items = [
      { productId: 'p1', qty: 1, unitPrice: 1000, status: 'delivered', deliveredAt: '2026-12-05' },
      { productId: 'p2', qty: 1, unitPrice: 2000, status: 'delivered', deliveredAt: '2026-12-06' },
      { productId: 'p3', qty: 1, unitPrice: 3000, status: 'delivered', deliveredAt: '2026-12-07', deliveredAtAuto: true },
    ];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const l = m.getAutoFilledDeliveredDates()[0] || {};
    return { count: l.count, value: l.value, deliveredAt: l.deliveredAt };
  });
  ok(multi.count === 1 && multi.value === 3000 && multi.deliveredAt === '2026-12-07', 'فاتورة ٣ أصناف: العدد والقيمة وتاريخ السطر الأوتوماتيك بس', multi);

  // ٧هـ) سطر تاريخه تالف والطلبيه تاريخها سليم: بيتحسب بتاريخ الطلبية، ومش «ناقص»، ومش في القايمة
  const badRow = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10'; all[0].createdAt = ''; all[0].status = 'delivered'; all[0].deliveredAt = '';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered', deliveredAt: 'xx/yy/zz' }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const det = m.getCustomerStatementDetailed('c1', {});
    const line = (det.rows || []).find((r) => Math.abs((r.debit || 0) - 11400) < 0.01 || Math.abs((r.value || 0) - 11400) < 0.01);
    const listedBefore = m.getAutoFilledDeliveredDates().length;
    const rep = m.repairDeliveredDates();          // تحميل جديد: الإصلاح بيكتب تاريخ الفاتورة ويعلّمه للمراجعة
    const listedAfter = m.getAutoFilledDeliveredDates().length;
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    return { listedBefore, day: (line && (line.date || line.day)) || '', marked: !!(line && line.missing), repChanged: rep.changed, listedAfter, afterDate: it.deliveredAt || '', afterFlag: !!it.deliveredAtAuto };
  });
  ok(badRow.listedBefore === 0 && badRow.day === '2026-12-10' && !badRow.marked, 'تاريخ تالف + تاريخ طلبيه سليم = تاريخ الطلبية من غير علامة «ناقص»', badRow);
  ok(badRow.repChanged === 1 && badRow.listedAfter === 1 && badRow.afterDate === '2026-12-10' && badRow.afterFlag, 'وبعد التحميل التالي: الإصلاح بيكتب تاريخ الفاتورة ويعلّمه للمراجعة', badRow);

  // ٧ز) سطر وارث تاريخ تسليم حقيقي من الطلبية: الإصلاح ما بيكتبش عليه ولا بيدخله القايمة
  const inherit = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10'; all[0].createdAt = ''; all[0].status = 'delivered'; all[0].deliveredAt = '2026-12-09';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered' }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const rep = m.repairDeliveredDates();
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    return { changed: rep.changed, hasOwnDate: !!it.deliveredAt, flag: !!it.deliveredAtAuto, listed: m.getAutoFilledDeliveredDates().length };
  });
  ok(inherit.changed === 1 && inherit.hasOwnDate === true && inherit.flag && inherit.listed === 1, 'السطر الوارث تاريخ تسليم الطلبية: الإصلاح بيكتبه ويعلّمه للمراجعة (زي أي قارئ تاني للتاريخ)', inherit);

  // ٧و) خروج السطر من «مسلَّم» بيشيل علامة التراجع كمان
  const exitFlag = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered', deliveredAtNoAuto: true }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    m.updateOrderItemStatus('o1', 0, 'confirmed');
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    return { status: it.status, noAuto: !!it.deliveredAtNoAuto, hasDate: !!it.deliveredAt };
  });
  ok(exitFlag.status === 'confirmed' && exitFlag.noAuto === false && exitFlag.hasDate === false, 'الخروج من «مسلَّم» بيشيل علامة التراجع والتاريخ', exitFlag);

  // ٧ط) تراجع على سطر وارث تاريخ تسليم الطلبية: يفضل في القايمة (مايتخباش) ومحدش يلمس تعديل المستخدم
  const undoInherit = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10'; all[0].createdAt = ''; all[0].status = 'delivered'; all[0].deliveredAt = '2026-12-09';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered' }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    m.repairDeliveredDates();
    const r = m.undoDeliveredDatesRepair();
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    const l = m.getAutoFilledDeliveredDates()[0] || {};
    return { reverted: r.reverted, own: it.deliveredAt || '', noAuto: !!it.deliveredAtNoAuto, listed: !!l.id, undone: !!l.undone, used: l.usedDay || '' };
  });
  ok(undoInherit.reverted === 1 && undoInherit.own === '' && undoInherit.listed && undoInherit.undone && undoInherit.used === '2026-12-09', 'التراجع على سطر وارث تاريخ تسليم: السطر بيفضل ظاهر في القايمة باليوم الصح', undoInherit);

  // ٧ح) مزامنة الساب لما تغيّر حالة صنف لمسلَّم: بتاخد تاريخ التسليم اللي في شاشة المزامنة
  const sap = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10'; all[0].status = 'confirmed'; all[0].deliveredAt = '';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'confirmed' }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    let err = '';
    let res = {};
    try {
      res = m.applySapSync([{ kind: 'status', newState: 'delivered', productId: 'p1', orderId: 'o1', doc: 'SAP-1', canApply: true, label: 'حالة الصنف' }], { deliveryDate: '2026-12-09' });
    } catch (e) { err = String(e && e.message || e); }
    const it = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items[0];
    return { err, applied: res.applied, status: it.status, date: it.deliveredAt || '' };
  });
  ok(!sap.err && sap.status === 'delivered' && sap.date === '2026-12-09', 'مزامنة الساب بتغيّر الحالة لمسلَّم بتاريخ التسليم اللي في الشاشة', sap);

  // ٨) جدول طلبيات متعلَّم كتالف: الإصلاح ما يكتبش فوقه
  const corrupt = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all[0].date = '2026-12-10';
    all[0].items = [{ productId: 'p1', qty: 1, unitPrice: 11400, status: 'delivered', deliveredAt: '' }];
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const before = localStorage.getItem('erp_sales_orders');
    localStorage.setItem('__corrupt__registry', JSON.stringify([{ key: 'erp_sales_orders' }]));
    const r = m.repairDeliveredDates();
    const same = localStorage.getItem('erp_sales_orders') === before;
    localStorage.removeItem('__corrupt__registry');
    return { skipped: r.skipped || '', changed: r.changed, same };
  });
  ok(corrupt.changed === 0 && corrupt.skipped === 'corrupt' && corrupt.same, 'الإصلاح ما بيكتبش على جدول طلبيات متعلَّم كتالف', corrupt);

  // ٤) «تم التسليم» من غير تاريخ → يتعبّى تاريخ اليوم أوتوماتيك
  await open({ orderDate: '2026-12-10', orderStatus: 'unconfirmed', itemDelivered: false });
  const stamped = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    m.updateOrderStatus('o1', 'delivered', null);
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'))[0];
    return { status: o.items[0].status, deliveredAt: o.items[0].deliveredAt };
  });
  const today = await p.evaluate(() => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; });
  ok(stamped.status === 'delivered' && stamped.deliveredAt === today, '«تم التسليم» من غير تاريخ بياخد تاريخ النهاردة', stamped);

  // ٥) حركة قبل تاريخ الرصيد الافتتاحي: الكشف بيقولها بدل ما يخبيها
  await open({ orderDate: '2026-11-20', orderStatus: 'delivered', itemDelivered: true, deliveryDate: '2026-11-20' });
  r = await preview();
  ok(!r.rows.some((x) => x.includes('فاتورة بيع')), 'فاتورة قبل تاريخ الرصيد مش بتتحسب كحركة (قاعدة الرصيد الافتتاحي)', r.rows);
  ok(/قبل تاريخ الرصيد الافتتاحي/.test(r.sum), 'بس الكشف بيقول إن فيه حركة داخلة في الرصيد الافتتاحي', r.sum);

  // ٦) طلبية «تم التسليم» وأصنافها لأ: بادج في صف الفاتورة + كارت المراجعة
  await open({ orderDate: '2026-12-10', orderStatus: 'delivered', itemDelivered: false }, 'invoices.html');
  const badge = await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#ordersTable tr')].find((x) => {
      const inp = x.querySelector('.inv-number-input');
      return inp && inp.value === '900';
    });
    return tr ? tr.innerText.replace(/\s+/g, ' ') : '';
  });
  ok(/مسلَّمة وأصنافها لأ/.test(badge), 'صف الفاتورة بيقول «مسلَّمة وأصنافها لأ»', badge);
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await sleep(1200);
  const warn = await p.evaluate(() => {
    const line = document.getElementById('dataWarnLine');
    const btn = document.getElementById('dataWarnBtn');
    if (btn) btn.click();
    const body = document.getElementById('dataWarnBody');
    return (line ? line.innerText : '') + ' || ' + (body ? body.innerText.replace(/\s+/g, ' ') : '');
  });
  ok(/مسلَّمة وأصنافها لأ/.test(warn), 'كارت «حاجات محتاجة مراجعة» في الرئيسية بيعدّها', warn.slice(0, 300));

  ok(errs.length === 0, 'مفيش أخطاء JS', errs);
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
