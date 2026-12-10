// نفس الصنف على أكتر من سطر (بسعرين/بتاريخين): كل سطر لازم يفضل هو هو،
// والمرتجع مايتسجلش على سطر لسه مش متسلّم، وسعره يبقى بسعر سطره.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  let promptAnswer = '';
  p.on('dialog', async (d) => { try { if (d.type() === 'prompt') await d.accept(promptAnswer); else await d.accept(); } catch (e) {} });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));

  const seed = async () => {
    await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
    await p.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
      localStorage.setItem('erp_products', JSON.stringify([
        { id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 100, category: 'عام' },
        { id: 'p2', sku: 'P2', name: 'صنف تاني', basePrice: 200, category: 'عام' },
      ]));
      localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
    });
    await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  };

  // فاتورة 2×100 + 3×200 لنفس الصنف
  const mkOrder = (deliver) => p.evaluate(async (deliver) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 2, unitPrice: 100 }, { productId: 'p1', qty: 3, unitPrice: 200 }], date: '2026-03-05' });
    deliver.forEach(([idx, day]) => m.updateOrderItemStatus(o.id, idx, 'delivered', day));
    return o.id;
  }, deliver);

  const snap = (orderId) => p.evaluate(async (orderId) => {
    const m = await import('/erp-data-layer.js');
    const o = m.getAll(m.STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
    const lines = m.getSalesLines({ basis: 'delivery', includeReturns: true, vatRate: 0 });
    const sales = lines.filter((l) => l.kind === 'sale');
    const byMonth = {};
    sales.forEach((l) => { const k = String(l.date).slice(0, 7); byMonth[k] = Math.round(((byMonth[k] || 0) + l.gross) * 100) / 100; });
    return {
      statuses: o.items.map((it) => it.status), dates: o.items.map((it) => it.deliveredAt || null),
      prices: o.items.map((it) => it.unitPrice),
      balance: Math.round(m.getCustomerBalance('c1') * 100) / 100,
      sales: Math.round(sales.reduce((s, l) => s + l.gross, 0) * 100) / 100, byMonth,
    };
  }, orderId);

  const openAndSave = async (orderId) => {
    await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1500);
    const opened = await p.evaluate((id) => {
      const btn = document.querySelector(`[data-toggle="${id}"]`);
      if (!btn) return false;
      btn.click(); return true;
    }, orderId);
    if (!opened) return false;
    await sleep(900);
    const saved = await p.evaluate(() => { const s = document.querySelector('[data-save-items]'); if (!s) return false; s.click(); return true; });
    await sleep(1200);
    return saved;
  };

  // ---------- 1) حفظ من غير أي تعديل ----------
  await seed();
  const o1 = await mkOrder([[0, '2026-03-05']]);
  const before1 = await snap(o1);
  const saved1 = await openAndSave(o1);
  const after1 = await snap(o1);
  ok(saved1, 'مودال الأصناف اتفتح واتحفظ', saved1);
  ok(JSON.stringify(before1.statuses) === JSON.stringify(['delivered', 'confirmed']), 'قبل الحفظ: سطر مسلّم وسطر Confirmed', before1.statuses);
  ok(JSON.stringify(after1.statuses) === JSON.stringify(before1.statuses) && JSON.stringify(after1.dates) === JSON.stringify(before1.dates),
    'بعد حفظ من غير تعديل: حالات وتواريخ التسليم زي ما هي', { before: before1.statuses, after: after1.statuses, dates: after1.dates });
  ok(after1.balance === 200 && after1.sales === 200, 'الرصيد والمبيعات فضلوا 200 (مكانوش بقوا 800)', { balance: after1.balance, sales: after1.sales });

  // ---------- 2) سطرين مسلّمين بتاريخين ----------
  await seed();
  const o2 = await mkOrder([[0, '2026-03-05'], [1, '2026-04-20']]);
  const before2 = await snap(o2);
  await openAndSave(o2);
  const after2 = await snap(o2);
  ok(JSON.stringify(after2.dates) === JSON.stringify(before2.dates), 'تاريخ كل سطر فضل زي ما هو', { before: before2.dates, after: after2.dates });
  ok(after2.byMonth['2026-03'] === 200 && after2.byMonth['2026-04'] === 600, 'مارس 200 وأبريل 600 زي قبل الحفظ', { before: before2.byMonth, after: after2.byMonth });

  // ---------- 3) مرتجع على سطر لسه مش متسلّم ----------
  await seed();
  const o3 = await mkOrder([[0, '2026-03-05']]);
  const ret3 = await p.evaluate(async (orderId) => {
    const m = await import('/erp-data-layer.js');
    const out = {};
    try { m.recordReturn({ orderId, items: [{ productId: 'p1', qty: 1, idx: 1 }] }); out.res = 'ACCEPTED'; }
    catch (e) { out.res = e.message; }
    out.returns = m.getAll(m.STORAGE_KEYS.RETURNS).length;
    out.stock = m.getAll(m.STORAGE_KEYS.INVENTORY_TX).filter((t) => t.refType === 'sales_return').reduce((s, t) => s + t.qty, 0);
    out.balance = Math.round(m.getCustomerBalance('c1') * 100) / 100;
    return out;
  }, o3);
  ok(String(ret3.res).includes('قبل ما'), 'مرتجع على سطر مش متسلّم اترفض', ret3.res);
  ok(ret3.returns === 0 && ret3.stock === 0 && ret3.balance === 200, 'الرفض ما سابش أثر: لا مرتجع ولا مخزون والرصيد 200', ret3);

  // ---------- 4) مرتجع على سطرين بسعرين ----------
  await seed();
  const o4 = await mkOrder([[0, '2026-03-05'], [1, '2026-03-05']]);
  const ret4 = await p.evaluate(async (orderId) => {
    const m = await import('/erp-data-layer.js');
    const r = m.recordReturn({ orderId, items: [{ productId: 'p1', qty: 1, unitPrice: 100, idx: 0 }, { productId: 'p1', qty: 1, unitPrice: 200, idx: 1 }] });
    return { entries: r.items.map((i) => ({ qty: i.qty, unitPrice: i.unitPrice })), total: r.totalValue, balance: Math.round(m.getCustomerBalance('c1') * 100) / 100 };
  }, o4);
  ok(ret4.total === 300, 'المرتجع اتسجل 300 (100 + 200) مش 400', ret4);
  ok(ret4.balance === 500, 'الرصيد 800 − 300 = 500', ret4);

  // ---------- 5) خانة المرتجع مخفية على السطر اللي مش متسلّم ----------
  await seed();
  const o5 = await mkOrder([[0, '2026-03-05']]);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1500);
  await p.evaluate((id) => { const btn = document.querySelector(`[data-toggle="${id}"]`); if (btn) btn.click(); }, o5);
  await sleep(900);
  const fields = await p.evaluate(() => [...document.querySelectorAll('#itemsModalBody .inv-row')].map((r) => ({
    idx: r.dataset.idx, hasReturn: !!r.querySelector('.item-return-qty'),
  })));
  ok(fields.length === 2 && fields[0].hasReturn === true && fields[1].hasReturn === false,
    'خانة المرتجع ظاهرة على السطر المسلّم بس', fields);

  // ---------- 6) لصق صنف موجود من الشيت (بيمشي على updateOrderItems) ----------
  await seed();
  const o6 = await mkOrder([[0, '2026-03-05']]);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1500);
  await p.evaluate((id) => { const btn = document.querySelector(`[data-toggle="${id}"]`); if (btn) btn.click(); }, o6);
  await sleep(900);
  promptAnswer = 'P1\t1';
  const pasteClicked = await p.evaluate(() => { const btn = document.querySelector('[data-inv-paste]'); if (!btn) return false; btn.click(); return true; });
  await sleep(1500);
  const after6 = await snap(o6);
  ok(pasteClicked, 'زر اللصق موجود واتضغط', pasteClicked);
  ok(JSON.stringify(after6.statuses) === JSON.stringify(['delivered', 'confirmed']), 'بعد اللصق: حالة السطر المسلّم زي ما هي', after6.statuses);
  ok(after6.dates[0] && String(after6.dates[0]).startsWith('2026-03-05'), 'تاريخ تسليم السطر الأول زي ما هو', after6.dates);
  ok(after6.balance === 300, 'الرصيد 300 (3 قطع × 100 على السطر المسلّم) والسطر التاني لسه مش محسوب', { balance: after6.balance, statuses: after6.statuses });

  // ---------- 7) إضافة سطر جديد لنفس الصنف بسعر تاني ----------
  await seed();
  const o7 = await mkOrder([[0, '2026-03-05']]);
  const after7 = await p.evaluate(async (orderId) => {
    const m = await import('/erp-data-layer.js');
    const o = m.getAll(m.STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
    const items = o.items.map((it, idx) => ({ idx, productId: it.productId, qty: it.qty, unitPrice: it.unitPrice }));
    items.push({ productId: 'p1', qty: 1, unitPrice: 500 });   // سطر جديد من البحث، من غير رقم سطر
    m.updateOrderItems(orderId, items);
    const o2 = m.getAll(m.STORAGE_KEYS.SALES_ORDERS).find((x) => x.id === orderId);
    return { statuses: o2.items.map((it) => it.status), dates: o2.items.map((it) => it.deliveredAt || null), prices: o2.items.map((it) => it.unitPrice) };
  }, o7);
  ok(JSON.stringify(after7.statuses) === JSON.stringify(['delivered', 'confirmed', 'confirmed']), 'السطر المسلّم فضل مسلّم والسطرين الجداد Confirmed', after7.statuses);
  ok(after7.dates[0] && String(after7.dates[0]).startsWith('2026-03-05') && !after7.dates[2], 'تاريخ التسليم فضل على سطره بس', after7.dates);

  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 3));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
