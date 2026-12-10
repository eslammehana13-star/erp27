// فصل أصناف مش مؤكدة على الساب من جوه الطلبية لفاتورة منفصلة بدون رقم.
// اللي بيتأكد هنا: التحديد للأصناف غير المؤكدة بس، الفاتورة الجديدة من غير رقم فاتورة ورقم طلبية،
// الكميات والأسعار بتنقل زي ما هي، والباقي بيفضل في الطلبية الأصلية، ومفيش أخطاء JS.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', createdAt: now, name: 'Elmamlouk', code: '8200100014', payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 1000000, discountRate: 0, checkDays: 60, phone: '', changeLog: [] }]));
    const prods = [['p1', 'لانجة فريزر', 'KDN86AI3E9', 69999], ['p2', 'غسالة', 'WGB2440XEG', 45499], ['p3', 'غسالة اطباق', 'SMS4EMI60V', 41999], ['p4', 'مكواة', 'BGS412000', 9499], ['p5', 'مكنسة', 'BGS412234A', 8499]];
    localStorage.setItem('erp_products', JSON.stringify(prods.map(([id, name, sku, basePrice]) => ({ id, createdAt: now, name, sku, basePrice, category: 'MDA | أجهزة', unit: 'قطعة' }))));
    localStorage.setItem('erp_stock_status_log', JSON.stringify(prods.map(([id], i) => ({ id: 'a' + i, createdAt: now, batch: now, productId: id, atp: 50, incoming: 0, orders: 0, remaining: 50, pxxGroup: '', note: '', date: now }))));
    localStorage.setItem('erp_sales_orders', JSON.stringify([{ id: 'o1', createdAt: now, customerId: 'c1', date: '2026-12-01', invoiceNo: '314', orderNumber: '', status: 'confirmed', discountRate: 10, total: 0,
      items: [
        { productId: 'p1', qty: 2, unitPrice: 69999, status: 'unconfirmed' },
        { productId: 'p2', qty: 1, unitPrice: 45499, status: 'unconfirmed' },
        { productId: 'p3', qty: 3, unitPrice: 41999, status: 'unconfirmed' },
        { productId: 'p4', qty: 2, unitPrice: 9499, status: 'confirmed' },
        { productId: 'p5', qty: 4, unitPrice: 8499, status: 'delivered' },
      ] }]));
    localStorage.setItem('erp_settings', JSON.stringify({ atpLatestBatch: { id: now, date: now, count: 5 } }));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await sleep(2000);
  await p.evaluate(() => document.querySelector('[data-toggle="o1"]').click());
  await sleep(1200);

  const picks = await p.evaluate(() => document.querySelectorAll('.inv-pick').length);
  ok(picks === 4, 'التحديد بيتاح لكل صنف لسه متصرفش ولا اتسلّم (4 من 5 — المستلَّم بس من غير مربع)', picks);

  // الإجمالي المتوقع قبل الفصل = مجموع (كمية × سعر) ناقص خصم 10% — الطلبية المزروعة total بتاعها صفر
  const before = await p.evaluate(() => {
    const o = JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1');
    return o.items.reduce((s, i) => s + i.qty * i.unitPrice, 0) * (1 - (o.discountRate || 0) / 100);
  });
  await p.evaluate(() => { const boxes = [...document.querySelectorAll('.inv-pick')]; boxes[0].click(); boxes[1].click(); });
  await sleep(200);
  const label = await p.evaluate(() => { const b = document.querySelector('[data-split-unconfirmed]'); return { text: b.textContent.trim(), disabled: b.disabled }; });
  ok(!label.disabled && label.text.includes('2'), 'الزرار بيفعّل ويقول العدد: ' + label.text, label);

  await p.evaluate(() => document.querySelector('[data-split-unconfirmed]').click());
  await sleep(1200);

  const after = await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const parent = all.find((o) => o.id === 'o1');
    const child = all.find((o) => o.unconfirmedSplit);
    return {
      count: all.length,
      parentItems: parent.items.map((i) => i.productId).sort(),
      parentTotal: parent.total,
      child: child ? { items: child.items.map((i) => i.productId).sort(), invoiceNo: child.invoiceNo, orderNumber: child.orderNumber, total: child.total, status: child.status, splitFrom: child.splitFrom, qty: child.items.reduce((s, i) => s + i.qty, 0) } : null,
      title: document.getElementById('itemsModalTitle').textContent.trim(),
      rows: document.querySelectorAll('.inv-row').length,
    };
  });
  ok(after.count === 2, 'اتعملت فاتورة تانية', after.count);
  ok(JSON.stringify(after.parentItems) === JSON.stringify(['p3', 'p4', 'p5']), 'الباقي في الطلبية الأصلية p3,p4,p5', after.parentItems);
  ok(!!after.child && JSON.stringify(after.child.items) === JSON.stringify(['p1', 'p2']), 'الأصناف اتفصلت p1,p2', after.child && after.child.items);
  ok(after.child && (after.child.invoiceNo === null || after.child.invoiceNo === ''), 'الفاتورة الجديدة من غير رقم فاتورة', after.child && after.child.invoiceNo);
  ok(after.child && (after.child.orderNumber === null || after.child.orderNumber === ''), 'ومن غير رقم طلبية', after.child && after.child.orderNumber);
  ok(after.child && after.child.splitFrom === 'o1', 'مربوطة بالطلبية الأصلية', after.child && after.child.splitFrom);
  ok(after.child && after.child.qty === 3, 'الكميات اتنقلت زي ما هي (2+1)', after.child && after.child.qty);
  ok(Math.abs((after.child.total + after.parentTotal) - before) < 1, 'مجموع الفاتورتين = إجمالي الطلبية قبل الفصل', { child: after.child.total, parent: after.parentTotal, before });
  ok(after.title === 'فاتورة بدون رقم', 'عنوان النافذة بيقول فاتورة بدون رقم', after.title);
  ok(after.rows === 2, 'النافذة فتحت على الفاتورة الجديدة بأصنافها (2)', after.rows);
  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));

  console.log(`\nsplit-unconfirmed: ${pass} ok, ${fail} fail`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
