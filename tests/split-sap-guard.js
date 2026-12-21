// حماية الفصل من الحجز المزدوج على الساب.
// اللي بيتأكد هنا: الفاتورة اللي عليها أمر ساب مينفعش يتفصل منها أي صنف (حتى لو حالته confirmed أو unconfirmed)،
// لأن كل أصنافها محجوزة على الساب خلاص. والفصل لسه شغال عادي لفاتورة من غير أمر ساب،
// والمؤكد والمش مؤكد بيتنقلوا، والمصروف (release) والمتسلّم (delivered) بيترفضوا.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DL = 'erp-data-layer.js?v=rz2';

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1000 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', createdAt: now, name: 'Elmamlouk', code: '8200100014', payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 5000000, discountRate: 0, checkDays: 60, phone: '', changeLog: [] }]));
    const prods = [['p1', 'لانجة فريزر', 'KDN86AI3E9', 69999], ['p2', 'غسالة', 'WGB2440XEG', 45499], ['p3', 'غسالة اطباق', 'SMS4EMI60V', 41999], ['p4', 'مكواة', 'BGS412000', 9499], ['p5', 'مكنسة', 'BGS412234A', 8499], ['p6', 'بوتاجاز', 'HGG7221', 25999], ['p7', 'تكييف', 'ASGA12', 39999], ['p8', 'شفاط', 'DWB96', 12999]];
    localStorage.setItem('erp_products', JSON.stringify(prods.map(([id, name, sku, basePrice]) => ({ id, createdAt: now, name, sku, basePrice, category: 'MDA | أجهزة', unit: 'قطعة' }))));
    localStorage.setItem('erp_stock_status_log', JSON.stringify(prods.map(([id], i) => ({ id: 'a' + i, createdAt: now, batch: now, productId: id, atp: 50, incoming: 0, orders: 0, remaining: 50, pxxGroup: '', note: '', date: now }))));
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      // فاتورة عليها أمر ساب — صنف مؤكد وصنف مش مؤكد، والاتنين محجوزين على الساب
      { id: 'o-sap', createdAt: now, customerId: 'c1', date: '2026-12-01', invoiceNo: '500', orderNumber: '4500012345', orderNumberUpdatedAt: now, bookedAt: now, status: 'confirmed', discountRate: 0, total: 0,
        items: [{ productId: 'p1', qty: 1, unitPrice: 69999, status: 'confirmed' }, { productId: 'p2', qty: 2, unitPrice: 45499, status: 'unconfirmed' }] },
      // فاتورة من غير أمر ساب — مؤكد ومش مؤكد لازم يتنقلوا، وواحد يفضل
      { id: 'o-ok', createdAt: now, customerId: 'c1', date: '2026-12-02', invoiceNo: '501', orderNumber: '', status: 'confirmed', discountRate: 10, total: 0,
        items: [{ productId: 'p3', qty: 1, unitPrice: 41999, status: 'confirmed' }, { productId: 'p4', qty: 3, unitPrice: 9499, status: 'unconfirmed' }, { productId: 'p5', qty: 1, unitPrice: 8499, status: 'confirmed' }] },
      // فاتورة من غير أمر ساب فيها مصروف ومتسلّم — دول مينفعش يتنقلوا، والباقي ينفع
      { id: 'o-blocked', createdAt: now, customerId: 'c1', date: '2026-12-03', invoiceNo: '502', orderNumber: '', status: 'confirmed', discountRate: 0, total: 0,
        items: [{ productId: 'p6', qty: 1, unitPrice: 25999, status: 'release' }, { productId: 'p7', qty: 1, unitPrice: 39999, status: 'delivered', deliveredAt: '2026-12-04' }, { productId: 'p8', qty: 2, unitPrice: 12999, status: 'confirmed' }] },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ atpLatestBatch: { id: now, date: now, count: 8 } }));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await sleep(2000);

  // ---------- 1) فاتورة عليها أمر ساب: مفيش تحديد ولا زرار، والسبب ظاهر ----------
  await p.evaluate(() => document.querySelector('[data-toggle="o-sap"]').click());
  await sleep(1000);
  const sap = await p.evaluate(() => ({
    boxes: document.querySelectorAll('.inv-pick').length,
    pickAll: !!document.querySelector('.inv-pick-all'),
    btn: !!document.querySelector('[data-split-unconfirmed]'),
    note: (document.querySelector('.inv-split-note') || {}).textContent || '',
    locks: document.querySelectorAll('.inv-lock').length,
    lockTitle: (document.querySelector('.inv-lock') || {}).title || '',
    noSplitClass: !!document.querySelector('.inv-panel.inv-no-split'),
  }));
  ok(sap.boxes === 0 && !sap.pickAll, 'فاتورة عليها أمر ساب: مفيش أي مربع تحديد', sap);
  ok(!sap.btn, 'ومفيش زرار فصل خالص', sap.btn);
  ok(/4500012345/.test(sap.note), 'البانل بيقول السبب ورقم أمر الساب: ' + sap.note.trim().slice(0, 90), sap.note);
  ok(sap.locks === 2 && /ساب/.test(sap.lockTitle), 'الصنفين مقفولين والسبب في التلميح', { locks: sap.locks, t: sap.lockTitle });
  ok(sap.noSplitClass, 'عمود التحديد اتشال من الفاتورة دي', sap.noSplitClass);

  // ---------- 2) نفس الحالة من الـ API مباشرة (الحماية مش في الشاشة بس) ----------
  for (const pid of ['p1', 'p2']) {
    const guard = await p.evaluate(async (args) => {
      const mod = await import('./' + args.dl);
      const before = JSON.parse(localStorage.getItem('erp_sales_orders')).length;
      try { mod.splitUnconfirmedItems('o-sap', [args.pid]); } catch (e) { return { msg: e.message, added: JSON.parse(localStorage.getItem('erp_sales_orders')).length - before }; }
      return { msg: 'NO-THROW', added: JSON.parse(localStorage.getItem('erp_sales_orders')).length - before };
    }, { dl: DL, pid });
    ok(guard.msg !== 'NO-THROW' && /4500012345/.test(guard.msg), `فصل ${pid} من فاتورة عليها أمر ساب بيترفض`, guard);
    ok(guard.added === 0, `ومفيش فاتورة جديدة اتعملت (${pid})`, guard.added);
  }
  const sapIntact = await p.evaluate(() => {
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o-sap');
    return { n: o.items.length, items: o.items.map((i) => i.productId).sort(), orderNumber: o.orderNumber };
  });
  ok(sapIntact.n === 2 && JSON.stringify(sapIntact.items) === JSON.stringify(['p1', 'p2']) && sapIntact.orderNumber === '4500012345', 'الفاتورة زي ما هي: صنفين وأمر الساب محفوظ', sapIntact);

  // ---------- 3) فاتورة من غير أمر ساب: المؤكد والمش مؤكد بيتنقلوا ----------
  await p.evaluate(() => { document.getElementById('itemsModalClose').click(); document.querySelector('[data-toggle="o-ok"]').click(); });
  await sleep(1000);
  const okBoxes = await p.evaluate(() => document.querySelectorAll('.inv-pick').length);
  ok(okBoxes === 3, 'فاتورة من غير أمر ساب: التحديد متاح للتلاتة', okBoxes);
  const okBefore = await p.evaluate(() => {
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o-ok');
    return o.items.reduce((s, i) => s + i.qty * i.unitPrice, 0) * (1 - (o.discountRate || 0) / 100);
  });
  await p.evaluate(() => {
    const boxes = [...document.querySelectorAll('.inv-pick')];
    boxes.find((c) => c.dataset.pick === 'p3').click();
    boxes.find((c) => c.dataset.pick === 'p4').click();
  });
  await sleep(200);
  await p.evaluate(() => document.querySelector('[data-split-unconfirmed]').click());
  await sleep(1200);
  const moved = await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const parent = all.find((o) => o.id === 'o-ok');
    const child = all.find((o) => o.splitFrom === 'o-ok');
    return {
      count: all.length,
      parentItems: parent.items.map((i) => i.productId).sort(),
      parentTotal: parent.total,
      child: child ? { items: child.items.map((i) => i.productId).sort(), qty: child.items.reduce((s, i) => s + i.qty, 0), invoiceNo: child.invoiceNo, orderNumber: child.orderNumber, total: child.total, statuses: child.items.map((i) => i.status) } : null,
    };
  });
  ok(moved.count === 4, 'اتعملت فاتورة جديدة واحدة', moved.count);
  ok(!!moved.child && JSON.stringify(moved.child.items) === JSON.stringify(['p3', 'p4']), 'المؤكد (p3) والمش مؤكد (p4) اتنقلوا', moved.child);
  ok(moved.child && moved.child.qty === 4, 'الكميات زي ما هي (1+3)', moved.child && moved.child.qty);
  ok(moved.child && moved.child.invoiceNo === null && moved.child.orderNumber === null, 'الفاتورة الجديدة بدون رقم فاتورة ولا أمر ساب', moved.child);
  ok(JSON.stringify(moved.parentItems) === JSON.stringify(['p5']), 'الباقي في الأصلية p5', moved.parentItems);
  ok(Math.abs((moved.child.total + moved.parentTotal) - okBefore) < 1, 'مجموع الفاتورتين = إجمالي الطلبية قبل الفصل', { c: moved.child.total, p: moved.parentTotal, okBefore });

  // ---------- 4) المصروف والمتسلّم: مقفولين ----------
  await p.evaluate(() => { document.getElementById('itemsModalClose').click(); document.querySelector('[data-toggle="o-blocked"]').click(); });
  await sleep(1000);
  const blocked = await p.evaluate(() => ({
    boxes: [...document.querySelectorAll('.inv-pick')].map((c) => c.dataset.pick),
    locks: [...document.querySelectorAll('.inv-lock')].map((l) => l.title),
  }));
  ok(JSON.stringify(blocked.boxes) === JSON.stringify(['p8']), 'المتاح للتحديد p8 بس (المؤكد)', blocked.boxes);
  ok(blocked.locks.length === 2 && blocked.locks.every((t) => /اتصرف|اتسلّم/.test(t)), 'المصروف والمتسلّم عليهم قفل بسببه', blocked.locks);
  for (const pid of ['p6', 'p7']) {
    const guard = await p.evaluate(async (args) => {
      const mod = await import('./' + args.dl);
      try { mod.splitUnconfirmedItems('o-blocked', [args.pid]); } catch (e) { return e.message; }
      return 'NO-THROW';
    }, { dl: DL, pid });
    ok(guard !== 'NO-THROW' && /اتصرف|اتسلّمت|اتسلمت/.test(guard), `فصل ${pid} (مصروف/متسلّم) بيترفض`, guard);
  }

  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\nsplit-sap-guard: ${pass} ok, ${fail} fail`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
