// مزامنة الساب: ربط الأوردر الأصلي بدل عمل نسخة تانية لما الأصناف مختلفة شوية —
// وكل الحالات اللي لازم تفضل فيها الأوردرات منفصلة (أصناف مش مشتركة، مرشّحين، رقم طلبية موجود، تاريخ بعيد، عميل مختلف).
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });

  const res = await p.evaluate(async () => {
    const CUST = (id, code, name) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', name, code, category: 'تجارة', openingBalance: 0, creditLimit: 0, phone: '', discountRate: 0, openingBalanceDate: null, payType: 'credit', checkDays: 0, changeLog: [] });
    const PRODS = ['AAA1', 'AAA2', 'AAA3', 'AAA4', 'AAA5'].map((sku, i) => ({ id: 'p' + (i + 1), createdAt: '2026-01-01T00:00:00.000Z', name: 'صنف ' + sku, sku, unit: 'قطعة', basePrice: 15000, category: 'MDA | بوتاجازات', reorderLevel: 0, openingStock: 0 }));
    const pidOf = (sku) => PRODS.find((x) => x.sku === sku).id;
    const mkOrder = (id, custId, date, lines, extra) => {
      const items = lines.map(([sku, qty, price]) => ({ productId: pidOf(sku), qty, unitPrice: price || 1140, status: 'confirmed' }));
      const subtotal = items.reduce((s, i) => s + i.qty * i.unitPrice, 0);
      return { id, createdAt: date + 'T09:00:00.000Z', customerId: custId, repId: null, items, subtotal, cashDiscount: false, discountRate: 0, discountAmount: 0, total: subtotal, date, invoiceNo: '#' + id, orderNumber: null, sentByEmail: false, archived: false, status: 'confirmed', confirmedAt: date + 'T13:00:00.000Z', ...extra };
    };
    // سطر الساب: تاريخ | رقم المستند | كود العميل | الصنف | الوصف | كمية | سعر صافي | حالة
    const sapRow = (date, doc, custCode, sku, qty, net) => [date, doc, custCode, sku, 'صنف ' + sku, qty, net, ''].join('\t');

    const run = async (orders, sapText, customers = [CUST('c1', '8200100014', 'تاجر ١'), CUST('c2', '8200100022', 'تاجر ٢')]) => {
      localStorage.clear();
      localStorage.setItem('erp_products', JSON.stringify(PRODS));
      localStorage.setItem('erp_customers', JSON.stringify(customers));
      localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
      const m = await import('./erp-data-layer.js?cb=' + Math.random());
      const pv = m.previewSapSync(sapText, {});
      const kinds = pv.diffs.map((d) => d.kind);
      const linkDiff = pv.diffs.find((d) => d.kind === 'link');
      const ap = m.applySapSync(pv.diffs, {});
      const after = JSON.parse(localStorage.getItem('erp_sales_orders') || '[]');
      return {
        kinds, invoices: pv.invoices.map((i) => ({ status: i.status, doc: i.doc, orderId: i.orderId, items: i.items.map((x) => x.sku + ':' + x.localQty + '>' + x.sapQty) })),
        linkLabel: linkDiff ? linkDiff.label : null, linkNote: linkDiff ? linkDiff.note : null, linkOrderId: linkDiff ? linkDiff.orderId : null,
        created: ap.created, linked: ap.linked, updated: ap.updatedOrders, skipped: ap.skipped,
        orderCount: after.filter((o) => !o.voided).length,
        orders: after.map((o) => ({ id: o.id, num: o.orderNumber || '', items: o.items.map((i) => i.productId + ':' + i.qty).join(','), total: o.total })),
      };
    };

    const out = {};

    // ١) نفس العميل، نفس اليوم، الأصناف مختلفة (صنف زيادة في الساب) ← ربط، مش نسخة
    out.case1 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]])],
      sapRow('2026-12-09', '20001111', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20001111', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ٢) أصناف مش مشتركة خالص ← أوردرين مختلفين فعلاً، لازم يفضلوا منفصلين
    out.case2 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]])],
      sapRow('2026-12-09', '20002222', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ٣) مرشّحين (أوردرين لنفس التاجر بنفس اليوم) ← غامض، مفيش ربط
    out.case3 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]]), mkOrder('o2', 'c1', '2026-12-09', [['AAA1', 4]])],
      sapRow('2026-12-09', '20003333', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20003333', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ٤) تشابه ضعيف (صنف مشترك من ٣) ← منفصلين
    out.case4 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10], ['AAA3', 2]])],
      sapRow('2026-12-09', '20004444', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20004444', '8200100014', 'AAA4', 2, 15037) + '\n');

    // ٥) الأوردر عليه رقم طلبية تاني (مش في الملف) ← مش بنلمسه
    out.case5 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]], { orderNumber: '99999999' })],
      sapRow('2026-12-09', '20005555', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20005555', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ٦) التاريخ بعيد (٤٥ يوم) ← منفصلين
    out.case6 = await run([mkOrder('o1', 'c1', '2026-10-25', [['AAA1', 10]])],
      sapRow('2026-12-09', '20006666', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20006666', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ٧) نفس الأصناف بالظبط ← الربط القديم زي ما هو
    out.case7 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]])],
      sapRow('2026-12-09', '20007777', '8200100014', 'AAA1', 10, 15037) + '\n');

    // ٨) نفس الأصناف بس عميل مختلف ← مفيش ربط
    out.case8 = await run([mkOrder('o1', 'c2', '2026-12-09', [['AAA1', 10]])],
      sapRow('2026-12-09', '20008888', '8200100014', 'AAA1', 10, 15037) + '\n');

    // ٩) الأصناف مختلفة (نص مشترك) + صنف زيادة عندك وصنف ناقص: الربط + الفروق بيتطبقوا مع بعض
    out.case9 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10], ['AAA3', 3], ['AAA5', 1]])],
      sapRow('2026-12-09', '20009999', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20009999', '8200100014', 'AAA3', 3, 15037) + '\n' + sapRow('2026-12-09', '20009999', '8200100014', 'AAA2', 4, 15037) + '\n');

    // ١٠) نفس الصنف بكمية مختلفة ← ممكن أوردر تاني أو توريد جزئي، مفيش ربط
    out.case10 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]])],
      sapRow('2026-12-09', '20010010', '8200100014', 'AAA1', 2, 15037) + '\n');

    // ١١) أوردر ملغي (voided) ← مفيش ربط
    out.case11 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]], { voided: true })],
      sapRow('2026-12-09', '20010011', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20010011', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ١٢) مستند الساب مرتجع (كمية سالبة) ← مفيش ربط
    out.case12 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10]])],
      sapRow('2026-12-09', '20010012', '8200100014', 'AAA1', -10, 15037) + '\n' + sapRow('2026-12-09', '20010012', '8200100014', 'AAA2', 5, 15037) + '\n');

    // ١٣) تشابه أصناف كفاية بس القيمة المشتركة أقل من نص قيمة الأوردر ← مفيش ربط
    out.case13 = await run([mkOrder('o1', 'c1', '2026-12-09', [['AAA1', 10, 1140], ['AAA3', 3, 1140], ['AAA5', 1, 900000]])],
      sapRow('2026-12-09', '20010013', '8200100014', 'AAA1', 10, 1000) + '\n' + sapRow('2026-12-09', '20010013', '8200100014', 'AAA3', 3, 1000) + '\n' + sapRow('2026-12-09', '20010013', '8200100014', 'AAA2', 4, 1000) + '\n');

    // ١٤) نفس الأصناف ونفس الكمية وفرق ٢٠ يوم ← جوه مدى الـ٣٠ يوم، فبيتربط
    out.case14 = await run([mkOrder('o1', 'c1', '2026-11-19', [['AAA1', 10]])],
      sapRow('2026-12-09', '20010014', '8200100014', 'AAA1', 10, 15037) + '\n');

    // ١٥) أصناف مختلفة شوية وفرق ٢٠ يوم ← نفس المدى، فبيتربط برضه
    out.case15 = await run([mkOrder('o1', 'c1', '2026-11-19', [['AAA1', 10]])],
      sapRow('2026-12-09', '20010015', '8200100014', 'AAA1', 10, 15037) + '\n' + sapRow('2026-12-09', '20010015', '8200100014', 'AAA2', 5, 15037) + '\n');

    return out;
  });

  console.log(JSON.stringify(res, null, 1));
  const c = res;
  ok(c.case1.kinds.includes('link') && c.case1.linkLabel.includes('الأصناف مختلفة'), '١) أصناف مختلفة بنفس العميل واليوم: بيتعرض ربط (مش نسخة) — ' + c.case1.kinds.join(','));
  ok(c.case1.created === 0 && c.case1.orderCount === 1, '١) مفيش نسخة اتضافت: أوردر واحد بس بعد المزامنة');
  ok(c.case1.orders[0].num === '20001111', '١) الأوردر الأصلي خد رقم الساب 20001111');
  ok(c.case1.orders[0].items.split(',').length === 2, '١) الصنف الناقص AAA2 اتضاف للأوردر نفسه: ' + c.case1.orders[0].items);
  ok(c.case2.kinds.includes('missing_order') && !c.case2.kinds.includes('link'), '٢) أصناف مش مشتركة: مفيش ربط — أوردر مستقل');
  ok(c.case2.created === 1 && c.case2.orderCount === 2, '٢) الحالة دي بتفضل نسخة في الساب (مش ربط)');
  ok(c.case3.kinds.includes('link') && c.case3.linkOrderId === 'o1', '٣) أوردرين لنفس التاجر: الربط بيروح للمرشّح اللي كميته مطابقة بس (o1)');
  ok(c.case3.orders.find((o) => o.id === 'o2') && !c.case3.orders.find((o) => o.id === 'o2').num, '٣) الأوردر التاني فضل مستقل من غير رقم');
  ok(!c.case4.kinds.includes('link'), '٤) تشابه ضعيف (١ من ٣ أصناف): مفيش ربط');
  ok(!c.case5.kinds.includes('link'), '٥) الأوردر عليه رقم طلبية تاني: مفيش ربط');
  ok(!c.case6.kinds.includes('link'), '٦) تاريخ بعيد ٤٥ يوم: مفيش ربط');
  ok(c.case7.kinds.includes('link') && c.case7.linkLabel === 'ربط برقم الساب', '٧) نفس الأصناف: الربط القديم زي ما هو');
  ok(c.case7.linked === 1 && c.case7.orderCount === 1, '٧) نفس الأصناف: ربط واحد ومفيش نسخة');
  ok(!c.case8.kinds.includes('link'), '٨) عميل مختلف: مفيش ربط');
  ok(c.case9.kinds.includes('link') && c.case9.kinds.includes('item_add') && c.case9.kinds.includes('item_remove'), '٩) الأصناف مختلفة: ربط + فروق الأصناف مع بعض — ' + c.case9.kinds.join(','));
  ok(c.case9.created === 0 && c.case9.orderCount === 1 && c.case9.skipped.length === 0, '٩) التطبيق نضيف: أوردر واحد، مفيش حاجة اتخطّت');
  ok(!c.case10.kinds.includes('link'), '١٠) نفس مجموعة الأصناف بكمية مختلفة (١٠ ضد ٢): مفيش ربط');
  ok(!c.case11.kinds.includes('link'), '١١) أوردر ملغي: مفيش ربط');
  ok(!c.case12.kinds.includes('link'), '١٢) مستند مرتجع بكمية سالبة: مفيش ربط');
  ok(!c.case13.kinds.includes('link'), '١٣) القيمة المشتركة أقل من نص الأوردر: مفيش ربط');
  ok(c.case14.kinds.includes('link') && c.case14.created === 0, '١٤) نفس الأصناف والكمية وفرق ٢٠ يوم: بيتربط (المدى ٣٠ يوم)');
  ok(c.case15.kinds.includes('link') && c.case15.created === 0, '١٥) أصناف مختلفة وفرق ٢٠ يوم: بيتربط برضه (نفس المدى)');
  ok(/فرق 20 يوم/.test(c.case15.linkNote || ''), '١٥) الربط بفرق أكتر من ٧ أيام بيوري تاريخ الأوردر وفرق الأيام — ' + (c.case15.linkNote || ''));
  ok(!/فرق/.test(c.case1.linkNote || ''), '١) الربط في نفس اليوم مش محتاج تحذير فرق الأيام');
  ok(errs.length === 0, 'مفيش أخطاء في الصفحة' + (errs.length ? ': ' + errs.join(' | ') : ''));

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
