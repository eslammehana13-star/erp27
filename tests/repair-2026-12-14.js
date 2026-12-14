// اختبارات بنود بريف الإصلاحات 2026-12-14 (1..6)
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SAP = [
  'Document Date\tSales Document\tSold-to Party\tSold-To Party Name\tMaterial\tMaterial Description\tSales Document Item\tOrder Quantity (Item)\tNet Value (Item)\tOverall Delivery Status Item Description',
  '2026-12-05\t9000001\tT01\tتاجر أول\tSKU1\tصنف واحد\t10\t1\t1000\tCompleted',
  '2026-12-05\t9000001\tT01\tتاجر أول\tSKU1\tصنف واحد\t10\t1\t1000\tCompleted',      // مكرر بالحرف
  '2026-12-05\t9000002\tT01\tتاجر أول\tSKU1\tصنف واحد\t20\t2\t1000\tCompleted',      // بند مختلف بنفس القيمة
  '2026-12-05\t9000002\tT01\tتاجر أول\tSKU2\tصنف تاني\t30\t2\t1000\tCompleted',     // بند تالت بنفس القيمة
  '2026-12-05\t9000003\tT01\tتاجر أول\tSKU1\tصنف واحد\t40\t1\t700\tCompleted',
  '2026-12-05\t9000003\tT01\tتاجر أول\tSKU1\tصنف واحد\t40\t1\t900\tCompleted',       // نفس البند بقيمة مختلفة = تعارض
].join('\n');

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 900 });
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  p.on('pageerror', (e) => console.log('  PAGEERROR', e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', sku: 'SKU1', name: 'صنف واحد', basePrice: 100, category: 'عام' },
      { id: 'p2', sku: 'SKU2', name: 'صنف تاني', basePrice: 0, category: 'عام' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);

  const out = await p.evaluate(async (sapText) => {
    const m = await import(new URL('erp-data-layer.js', location.href).href);
    const K = m.STORAGE_KEYS;
    const r = {};
    // ---- 1) التكرار والتعارض ----
    const pv = m.previewSapSync(sapText, { vatRate: 14 });
    r.dupCount = pv.duplicates;
    r.conflicts = (pv.conflicts || []).map((c) => ({ doc: c.doc, item: c.item, rows: c.rows.length, resolved: c.resolved }));
    r.docs = pv.counts.sapDocs;
    const confDoc = (pv.conflicts || [])[0] ? pv.conflicts[0].doc : null;
    r.conflictDocBlocked = confDoc ? pv.diffs.filter((d) => d.doc === confDoc && d.canApply).length === 0 : null;
    r.conflictDiffShown = pv.diffs.some((d) => d.kind === 'sap_conflict');
    // نفس الملف مع اختيار المستخدم للسطر الأول
    const cKey = (pv.conflicts || [])[0] ? pv.conflicts[0].key : null;
    const pv2 = m.previewSapSync(sapText, { vatRate: 14, resolveConflicts: cKey ? { [cKey]: 0 } : {} });
    r.afterChoice = { conflictsOpen: (pv2.conflicts || []).filter((c) => c.resolved === null).length };

    // ---- 2) جدول تالف ----
    const goodDump = m.exportAllData();   // نسخة سليمة قبل التلف (زي اللي بيحفظها المستخدم)
    const before = m.getAll(K.PRODUCTS).length;
    localStorage.setItem(K.PRODUCTS, '[{"id":"p1","name":"x"');   // JSON مقطوع
    const readBack = m.getAll(K.PRODUCTS);
    const corrupt = m.getCorruptTables();
    r.corrupt = { readBackEmpty: readBack.length === 0, registered: corrupt.length, quarantineKey: corrupt[0] && corrupt[0].quarantineKey, quarantined: corrupt[0] ? localStorage.getItem(corrupt[0].quarantineKey) : null };
    const addAfter = m.addRecord(K.PRODUCTS, { name: 'جديد', sku: 'X', basePrice: 10 });
    r.writeBlocked = addAfter === null;
    let exportThrew = false; try { m.exportAllData(); } catch (e) { exportThrew = /تالف/.test(e.message); }
    r.exportBlocked = exportThrew;
    const again = m.getCorruptTables().length;
    r.quarantineOnce = again === corrupt.length;
    // استعادة نسخة ترفع المنع
    let restored = false; try { restored = m.importBackup(goodDump) === true; } catch (e) { r.restoreErr = e.message; }
    r.restore = { restored, restoreErr: r.restoreErr || null, corruptAfter: m.getCorruptTables().length, products: m.getAll(K.PRODUCTS).map((x) => x.id), writeWorks: !!m.addRecord(K.PRODUCTS, { name: 'بعد الاستعادة', sku: 'Y', basePrice: 5 }) };

    // ---- 3) التقادم ----
    const d = '2026-12-01';
    const o1 = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 11400 }], date: d });
    m.updateOrderItemStatus(o1.id, 0, 'delivered', d);
    const o2 = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 5000 }], date: d }); // مش مسلّم
    // مرتجع على أوردر لسه ما اتسلّمنش (زي مرتجع قديم اتسجل قبل الحارس): بنكتبه مباشرة
    m.addRecord(K.RETURNS, { orderId: o2.id, customerId: 'c1', date: d, items: [{ productId: 'p1', qty: 1, unitPrice: 5000 }], totalValue: 5000 });
    const bal = m.getCustomerBalance('c1');
    const aging = m.getCustomerAging('c1');
    r.aging = { balance: Math.round(bal), openTotal: Math.round(aging.invoices.reduce((s, i) => s + i.remaining, 0)), invoices: aging.invoices.length };

    // ---- 4) سعر العرض صفر ----
    let offerThrew = false; try { m.setProductOffer('p1', 0); } catch (e) { offerThrew = true; }
    const afterZero = (m.getAll(K.PRODUCTS).find((x) => x.id === 'p1') || {}).offerPrice;
    m.setProductOffer('p1', null);
    const afterNull = (m.getAll(K.PRODUCTS).find((x) => x.id === 'p1') || {}).offerPrice;
    let zeroSaleThrew = false; try { m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 0 }], date: d }); } catch (e) { zeroSaleThrew = e.code === 'ZERO_PRICE_CONFIRM'; }
    const zeroSaleOk = !!m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 1, unitPrice: 0 }], date: d, confirmZeroPrice: true });
    r.offer = { offerThrew, afterZero, afterNull, zeroSaleThrew, zeroSaleOk, tagZero: m.zeroPriceTag(0), tagOk: m.zeroPriceTag(10) };
    m.updateRecord(K.PRODUCTS, 'p1', { offerPrice: 0 });   // بيانات قديمة فيها صفر
    r.priceZero = m.getEffectivePrice('p1');
    m.updateRecord(K.PRODUCTS, 'p1', { offerPrice: null });

    // ---- 5) سجل تدقيق الشيك ----
    const chk = m.addRecord(K.CHECKS, { customerId: 'c1', checkNumber: 'A1', amount: 100, status: 'holding', dueDate: d });
    try { m.closeCheck(chk.id, { reason: 'cancelled', keepReceipt: false }); } catch (e) { r.closeErr = e.message; }
    r.closeErrShown = r.closeErr || null;
    const log = m.getCheckAuditLog(chk.id);
    r.check = { entries: log.length, ids: [...new Set(log.map((x) => x.orderId))] };
    // سجل قديم بالـid الخام لازم يظهر برضه
    m.addRecord(K.AUDIT_LOG, { orderId: chk.id, action: 'قديم', details: 'سجل بصيغة قديمة', date: new Date().toISOString() });
    r.check.legacyVisible = m.getCheckAuditLog(chk.id).some((x) => x.action === 'قديم');
    return r;
  }, SAP);

  ok(out.dupCount === 1, '1) المكرر بالحرف اتشال مرة واحدة', out.dupCount);
  ok(out.docs === 3, '1) عدد مستندات الساب بعد شيل التكرار = 3', out.docs);
  ok(out.conflicts.length === 1 && out.conflicts[0].rows === 2, '1) التعارض (نفس البند بقيمتين) اتكشف', out.conflicts);
  ok(out.conflictDocBlocked === true, '1) الأوردر المتعارض ممنوع يتطبق قبل الاختيار');
  ok(out.conflictDiffShown === true, '1) سطر التعارض معروض للمستخدم يختار');
  ok(out.afterChoice.conflictsOpen === 0, '1) اختيار المستخدم بيحسم التعارض', out.afterChoice);
  ok(out.corrupt.readBackEmpty && out.corrupt.registered === 1, '2) الجدول التالف بيتسجل ومش بيرجع بيانات وهمية', out.corrupt);
  ok(!!out.corrupt.quarantined && out.corrupt.quarantined.includes('p1'), '2) النص التالف محفوظ في مفتاح منفصل', out.corrupt.quarantineKey);
  ok(out.writeBlocked === true, '2) الكتابة على الجدول التالف ممنوعة');
  ok(out.exportBlocked === true, '2) التصدير بيرفض ويسمّي الجدول');
  ok(out.quarantineOnce === true, '2) نسخة واحدة مش نسخة مع كل قراءة');
  ok(out.restore.restored && out.restore.corruptAfter === 0 && out.restore.writeWorks, '2) الاستعادة بترفع المنع والكتابة بترجع', out.restore);
  ok(Math.round(out.aging.balance) === 11400, '3) الرصيد = 11,400 (مرتجع على غير المسلّم ما بيتخصمش)', out.aging);
  ok(Math.round(out.aging.openTotal) === 11400, '3) التقادم بيعرض 11,400 فواتير مفتوحة زي الرصيد', out.aging);
  ok(out.offer.offerThrew === true && (out.offer.afterZero === null || out.offer.afterZero === undefined), '4) عرض بسعر صفر مرفوض ومكتبش أي قيمة', out.offer);
  ok(out.offer.afterNull === null, '4) null معناها إلغاء العرض ومسموحة');
  ok(out.offer.zeroSaleThrew === true && out.offer.zeroSaleOk === true, '4) فاتورة بسطر صفر بتطلب تأكيد قبل الحفظ', out.offer);
  ok(out.offer.tagZero.includes('سعر صفر') && out.offer.tagOk === '', '4) علامة «سعر صفر» موجودة للصفر ومش للأسعار العادية');
  ok(out.priceZero === 100, '4) getEffectivePrice بيعامل الصفر كأنه مفيش عرض', out.priceZero);
  ok(out.check.entries >= 1 && out.check.ids.every((x) => String(x).startsWith('check:')), '5) حركة إغلاق الشيك متخزنة بصيغة check:<id>', out.check);
  ok(out.check.legacyVisible === true, '5) السجل القديم بالـid الخام لسه ظاهر', out.check);

  // ---- 6) فلتر التجارة في مقارنة الأوردرات ----
  const p2 = await b.newPage();
  p2.on('dialog', async (d) => { await d.accept(); });
  await p2.goto(BASE + '/sap-accounts.html', { waitUntil: 'domcontentloaded' }); await sleep(800);
  await p2.evaluate(() => {
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p2.reload({ waitUntil: 'domcontentloaded' }); await sleep(1200);
  const input = await p2.$('#file_m');
  await input.uploadFile('/tmp/erp27/tests/fixtures/sap-orders-trade.xlsx');
  await sleep(2000);
  const summary = await p2.$eval('#out', (el) => el.innerText);
  ok(/طلبيات الساب 2/.test(summary), '6) المقارنة على تجارك بس: 2 أوردر من الساب', summary.slice(0, 200));
  ok(/اتشال 2 أوردر من الساب/.test(summary), '6) سطر بيقول كام أوردر اتشال لأنه برّه تجاره', summary.slice(0, 300));
  ok(!/9000003|9000004/.test(summary), '6) أوردرات الحسابات التانية مش ظاهرة في أي قائمة', summary.slice(0, 400));
  await p2.evaluate(() => { localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: [] })); });
  await p2.reload({ waitUntil: 'domcontentloaded' }); await sleep(1000);
  const input2 = await p2.$('#file_m');
  await input2.uploadFile('/tmp/erp27/tests/fixtures/sap-orders-trade.xlsx');
  await sleep(2000);
  const summary2 = await p2.$eval('#out', (el) => el.innerText);
  ok(/أكواد التجار لازم تتسجل/.test(summary2) && !/طلبيات الساب/.test(summary2), '6) لستة التجار فاضية: مقفولة برسالة مش بعرض كل الحسابات', summary2.slice(0, 200));

  await b.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
