// فصل الأصناف على بيانات فاتورة حقيقية زي اللي عند إسلام: كل الأصناف مخزّنة «confirmed».
// اللي بيتأكد هنا: المربعات ظاهرة لكل صنف لسه ما اتصرفش ولا اتسلّم، اللي اتصرف/اتسلّم بيتقفل،
// الوصف من غير كود الصنف، اتجاه النص الإنجليزي بيقص من الآخر، والفاتورة اللي بدون رقم مينفعش تتفصل تاني.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 768 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', createdAt: now, name: 'Elmamlouk', code: '8200100014', payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 1000000, discountRate: 0, checkDays: 60, phone: '', changeLog: [] }]));
    const prods = [
      ['p1', 'KDN86AI3E9 - اللانجة فريزر راسى - 687 لتر - ستانلس ستيل', 'KDN86AI3E9', 69999],
      ['p2', 'Free-standing Frontloader Fulsize - Series 8, Silver Inox, Home Connect, With Iron Assist', 'WGB2440XEG', 58999],
      ['p3', 'غسالة اطباق 60 سم 14 فرد - ستانلس ستيل (SMS4EMI60V)', 'SMS4EMI60V', 41999],
      ['p4', 'مكواة بخارية 2000 واط - ازرق', 'BGS412000', 9499],
      ['p5', 'Bagless Vacuum Cleaner - Series 6, 2200W BGS412234A', 'BGS412234A', 8499],
      ['p6', 'غسالة اطباق 60 سم 14 فرد - ستانلس ستيل', 'SMS6EMI62V', 47999],
      ['p7', 'مكواة بخارية 2200 واط', 'BGS3860LD', 9499],
      ['p8', 'مكنسة 1800 واط', 'BGS412345', 8499],
    ];
    localStorage.setItem('erp_products', JSON.stringify(prods.map(([id, name, sku, basePrice]) => ({ id, createdAt: now, name, sku, basePrice, category: 'MDA | أجهزة', unit: 'قطعة' }))));
    localStorage.setItem('erp_stock_status_log', JSON.stringify(prods.map(([id], i) => ({ id: 'a' + i, createdAt: now, batch: now, productId: id, atp: i === 4 ? 2 : 50, incoming: i === 0 ? 3 : i === 4 ? 18 : 0, orders: 0, remaining: i === 4 ? 2 : 50, pxxGroup: '', note: '', date: now }))));
    localStorage.setItem('erp_sales_orders', JSON.stringify([{ id: 'o1', createdAt: now, customerId: 'c1', date: '2026-12-01', invoiceNo: '314', orderNumber: '', status: 'confirmed', discountRate: 10, total: 0,
      items: [
        { productId: 'p1', qty: 3, unitPrice: 69999, status: 'confirmed' },
        { productId: 'p2', qty: 1, unitPrice: 58999, status: 'confirmed' },
        { productId: 'p3', qty: 2, unitPrice: 41999, status: 'confirmed' },
        { productId: 'p4', qty: 2, unitPrice: 9499, status: 'confirmed' },
        { productId: 'p5', qty: 5, unitPrice: 8499, status: 'confirmed' },
        { productId: 'p6', qty: 2, unitPrice: 47999, status: 'release' },
        { productId: 'p7', qty: 5, unitPrice: 9499, status: 'delivered' },
        { productId: 'p8', qty: 5, unitPrice: 8499, status: 'confirmed' },
      ] }]));
    localStorage.setItem('erp_settings', JSON.stringify({ atpLatestBatch: { id: now, date: now, count: 8 } }));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await sleep(1800);
  await p.evaluate(() => document.querySelector('[data-toggle="o1"]').click());
  await sleep(1200);

  const picks = await p.evaluate(() => ({ boxes: document.querySelectorAll('.inv-pick').length, locks: document.querySelectorAll('.inv-lock').length }));
  ok(picks.boxes === 6, 'كل صنف «مؤكد» ليه مربع تحديد (6 من 8) — المصروف والمستلَّم بس من غير مربع', picks);
  ok(picks.locks === 2, 'الصنف المصروف والمستلَّم مكانهم علامة مقفولة', picks.locks);

  const descs = await p.evaluate(() => [...document.querySelectorAll('.inv-row')].map((r) => ({
    sku: r.querySelector('.inv-sku').textContent.trim(),
    desc: r.querySelector('.inv-c-desc').textContent.trim(),
    dir: r.querySelector('.inv-c-desc').className,
  })));
  ok(!descs[0].desc.includes('KDN86AI3E9'), 'الكود اتشال من أول الوصف (شرطة)', descs[0].desc);
  ok(!descs[2].desc.includes('SMS4EMI60V'), 'الكود اتشال من آخر الوصف بين قوسين', descs[2].desc);
  ok(!descs[4].desc.includes('BGS412234A'), 'الكود اتشال من آخر وصف إنجليزي', descs[4].desc);
  ok(descs[0].dir.includes('rtl'), 'الوصف العربي اتجاهه rtl', descs[0].dir);
  ok(descs[1].dir.includes('ltr'), 'الوصف الإنجليزي اتجاهه ltr', descs[1].dir);

  const clip = await p.evaluate(() => {
    const el = [...document.querySelectorAll('.inv-c-desc')].find((e) => e.textContent.startsWith('Free-standing'));
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { dir: cs.direction, align: cs.textAlign, overflow: el.scrollWidth > el.clientWidth + 1, text: el.textContent.slice(0, 22) };
  });
  ok(clip && clip.dir === 'ltr' && clip.align === 'left', 'الإنجليزي محاذي للشمال فالقص من الآخر', clip);
  ok(clip && clip.text.startsWith('Free-standing'), 'أول حرف في الوصف الإنجليزي باين', clip && clip.text);

  const badges = await p.evaluate(() => [...document.querySelectorAll('.inv-row')].map((r) => {
    const b = r.querySelector('.inv-badge');
    return { sku: r.querySelector('.inv-sku').textContent.trim(), cls: b ? b.className : '', text: b ? b.textContent.trim() : '', hasInc: !!(b && b.querySelector('.inv-inc')) };
  }));
  ok(badges[4].cls.includes('over') && badges[4].text.replace(/\s+/g, '') === '2+18', 'المتاح 2 والكمية 5 — أحمر و«+18» جوه نفس الشارة', badges[4]);
  ok(badges[0].hasInc && badges[0].text.replace(/\s+/g, '') === '50+3', '«+3 جاي» جوه نفس شارة المتاح', badges[0]);

  await p.screenshot({ path: '/tmp/his-invoice-1366.png' });

  await p.evaluate(() => { const boxes = [...document.querySelectorAll('.inv-pick')]; boxes[0].click(); boxes[4].click(); });
  await sleep(200);
  const label = await p.evaluate(() => { const bt = document.querySelector('[data-split-unconfirmed]'); return { text: bt.textContent.trim(), disabled: bt.disabled }; });
  ok(!label.disabled && label.text.includes('2'), 'الزرار بيفعّل ويقول العدد: ' + label.text, label);

  const before = await p.evaluate(() => JSON.parse(localStorage.getItem('erp_sales_orders')).find((x) => x.id === 'o1').items.reduce((s, i) => s + i.qty * i.unitPrice, 0) * 0.9);
  await p.evaluate(() => document.querySelector('[data-split-unconfirmed]').click());
  await sleep(1200);

  const after = await p.evaluate(() => {
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const parent = all.find((o) => o.id === 'o1');
    const child = all.find((o) => o.unconfirmedSplit);
    return {
      count: all.length,
      parentItems: parent.items.map((i) => i.productId).sort(),
      parentTotal: parent.total, parentInvoiceNo: parent.invoiceNo,
      child: { items: child.items.map((i) => i.productId).sort(), invoiceNo: child.invoiceNo, orderNumber: child.orderNumber, total: child.total, customerId: child.customerId, date: child.date, discountRate: child.discountRate, statuses: child.items.map((i) => i.status) },
      childId: child.id,
      title: document.getElementById('itemsModalTitle').textContent.trim(),
      childBoxes: document.querySelectorAll('.inv-pick').length,
      childSplitBtn: !!document.querySelector('[data-split-unconfirmed]'),
      noSplitClass: !!document.querySelector('.inv-panel.inv-no-split'),
    };
  });
  ok(after.count === 2, 'اتعملت فاتورة تانية', after.count);
  ok(JSON.stringify(after.parentItems) === JSON.stringify(['p2', 'p3', 'p4', 'p6', 'p7', 'p8']), 'الباقي في الأصلية', after.parentItems);
  ok(JSON.stringify(after.child.items) === JSON.stringify(['p1', 'p5']), 'اللي اتفصل p1,p5', after.child.items);
  ok(after.child.invoiceNo === null && after.child.orderNumber === null, 'بدون رقم فاتورة ولا رقم طلبية', after.child);
  ok(after.parentInvoiceNo === '314', 'الطلبية الأصلية محتفظة برقم فاتورتها 314', after.parentInvoiceNo);
  ok(after.child.customerId === 'c1' && after.child.date === '2026-12-01' && after.child.discountRate === 10, 'نفس العميل والتاريخ والخصم', after.child);
  ok(Math.abs((after.child.total + after.parentTotal) - before) < 1, 'مجموع الفاتورتين = إجمالي الطلبية قبل الفصل', { c: after.child.total, p: after.parentTotal, before });
  ok(after.title === 'فاتورة بدون رقم', 'عنوان النافذة بيقول فاتورة بدون رقم', after.title);
  ok(after.childBoxes === 0 && !after.childSplitBtn && after.noSplitClass, 'الفاتورة بدون رقم مالهاش تحديد ولا زرار فصل', { boxes: after.childBoxes, btn: after.childSplitBtn, cls: after.noSplitClass });

  const guard = await p.evaluate(async (cid) => {
    const mod = await import('./erp-data-layer.js?v=rz2');
    try { mod.splitUnconfirmedItems(cid, ['p1']); return 'NO-THROW'; } catch (e) { return e.message; }
  }, after.childId);
  ok(/بدون رقم/.test(guard), 'فصل تاني من فاتورة بدون رقم بيترفض', guard);

  const voided = await p.evaluate(async () => {
    const mod = await import('./erp-data-layer.js?v=rz2');
    mod.voidOrder('o1');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    return all.filter((o) => o.voided).map((o) => o.id).length;
  });
  ok(voided === 2, 'إلغاء الأصلية بيلغي الجزء اللي بدون رقم معاها', voided);

  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\nsplit-unconfirmed-his-data: ${pass} ok, ${fail} fail`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
