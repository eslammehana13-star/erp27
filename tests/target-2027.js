// تارجت التجار 2027: الخطة بالفاميلي والشهور، والتوزيع على التجار من المسلَّم 2026، والخطة مقابل الفعلي.
// اللي بيتأكد هنا: الإجماليات 5,090 بالعيلة وبالشهر (وما تتغيّرش بعد أي تعديل)، كل تاجر بياخد نسبة
// من مسحوباته 2026، العميل الجديد بياخد نسبة البداية، حد النمو بيتحترم لما يكون ممكن، والفعلي جاي من المسلَّم.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FT = [1537, 388, 340, 499, 978, 1348];
const MT = [764, 305, 713, 305, 255, 458, 407, 407, 458, 254, 560, 204];

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 900 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    const codes = ['8200100014', '8200100021', '8200100035', '8200100042', '8200100058', '8200100066', '8200100073'];
    localStorage.setItem('erp_customers', JSON.stringify(codes.map((code, i) => ({ id: 'c' + i, createdAt: now, name: 'تاجر ' + (i + 1), code, payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 2000000, discountRate: 10, checkDays: 60, phone: '', changeLog: [] }))));
    const prods = [
      ['p1', 'بوتاجاز 90', 'HGV1F8Y52S', 'بوتاجازات'], ['p2', 'فرن مدمج', 'HBG636LB1', 'أفران'],
      ['p3', 'سطح طبخ', 'PCP6A6I90', 'أسطح طبخ'], ['p4', 'شفاط', 'DWB96', 'شفاطات'],
      ['p5', 'غسالة', 'WGA254AXEG', 'غسالات'], ['p6', 'غسالة أطباق', 'SMS4EMI60V', 'غسالات أطباق'],
      ['p7', 'ثلاجة', 'KDN86AI3E9', 'ثلاجات'], ['p8', 'ميكروويف', 'BFL524MS0', 'ميكروويف'],
      ['p9', 'مكنسة', 'BGS412234A', 'مكانس'], ['p10', 'مكواة', 'TDA3024030', 'مكاوي'],
    ];
    localStorage.setItem('erp_products', JSON.stringify(prods.map(([id, name, sku, fam]) => ({ id, createdAt: now, name, sku, basePrice: 10000, category: 'MDA | ' + fam, unit: 'قطعة' }))));
    localStorage.setItem('erp_stock_status_log', JSON.stringify(prods.map(([id], i) => ({ id: 'a' + i, createdAt: now, batch: now, productId: id, atp: 500, incoming: 0, orders: 0, remaining: 500, pxxGroup: '', note: '', date: now }))));
    const orders = [];
    let n = 0;
    codes.forEach((code, ci) => prods.forEach(([pid], pi) => {
      if ((ci + pi) % 3 === 0) return;
      const qty = 5 + ((ci * 7 + pi * 3) % 40);
      n++;
      orders.push({ id: 'o' + n, createdAt: now, customerId: 'c' + ci, date: `2026-0${1 + (pi % 9)}-15`, invoiceNo: String(300 + n), orderNumber: '', status: 'delivered', discountRate: 10, total: 0,
        items: [{ productId: pid, qty, unitPrice: 10000, status: 'delivered', deliveredAt: `2026-0${1 + (pi % 9)}-20` }] });
    }));
    orders.push({ id: 'o2027', createdAt: now, customerId: 'c0', date: '2027-01-10', invoiceNo: '900', orderNumber: '', status: 'delivered', discountRate: 10, total: 0,
      items: [{ productId: 'p1', qty: 20, unitPrice: 20000, status: 'delivered', deliveredAt: '2027-01-12' }] });
    localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
    localStorage.setItem('erp_settings', JSON.stringify({ atpLatestBatch: { id: now, date: now, count: 10 } }));
  });
  await p.goto(BASE + '/targets.html', { waitUntil: 'networkidle2' });
  await sleep(2600);

  const head = await p.evaluate(() => ({
    title: document.title,
    h1: document.querySelector('h1').textContent.trim(),
    planPanelOn: (document.getElementById('t_plan27') || {}).className,
    overflow: document.documentElement.scrollWidth > 1366,
    matrix: window.erpTarget2027.plan().matrix,
    marginsOk: window.erpTarget2027.marginsOk(),
  }));
  ok(/2027/.test(head.title) && /تارجت التجار 2027/.test(head.h1), 'الصفحة بقت «تارجت التجار 2027»', { t: head.title, h: head.h1 });
  ok(/on/.test(head.planPanelOn || ''), 'تبويب خطة 2027 هو المفتوح أول ما الصفحة تفتح', head.planPanelOn);
  ok(!head.overflow, 'مفيش سكرول أفقي على 1366', head.overflow);
  const rows = head.matrix.map((r) => r.reduce((a, c) => a + c, 0));
  const cols = MT.map((_, j) => head.matrix.reduce((s, r) => s + r[j], 0));
  ok(JSON.stringify(rows) === JSON.stringify(FT), 'كل فاميلي = رقمها في ملف التارجت', rows);
  ok(JSON.stringify(cols) === JSON.stringify(MT), 'كل شهر = رقمه', cols);
  ok(rows.reduce((a, c) => a + c, 0) === 5090, 'الإجمالي 5,090', rows.reduce((a, c) => a + c, 0));
  ok(head.marginsOk, 'marginsOk بترجّع true', head.marginsOk);

  // التوزيع: كل فاميلي مجموعها = رقم الخطة، والعميل الجديد بياخد نسبة البداية بالظبط
  const alloc = await p.evaluate(() => {
    const api = window.erpTarget2027, plan = api.plan(), ds = api.yearAllocation().ds;
    const out = [];
    for (let f = 0; f < 6; f++) {
      const rows2 = api.allocate(f, [1537, 388, 340, 499, 978, 1348][f], ds);
      out.push({ fam: f, total: rows2.reduce((s, r) => s + r.qty, 0), starters: rows2.filter((r) => r.base === 0).map((r) => r.qty), capped: rows2.filter((r) => r.base > 0).map((r) => ({ b: r.base, q: r.qty })), relaxed: rows2[0] && rows2[0].capRelaxed, starterPct: plan.guard.starterPct, maxGrowth: plan.guard.maxGrowthPct });
    }
    return out;
  });
  ok(alloc.every((a) => a.total === FT[a.fam]), 'مجموع توزيع كل فاميلي = رقم الخطة', alloc.map((a) => a.total));
  const withStarters = alloc.filter((a) => a.starters.length);
  ok(withStarters.length > 0, 'فيه عملاء من غير مسحوبات 2026 في العينة', withStarters.length);
  ok(withStarters.every((a) => a.starters.every((q) => q === Math.round(FT[a.fam] * a.starterPct / 100))), 'العميل الجديد بياخد نسبة البداية بالظبط من تارجت العيلة', withStarters.map((a) => [a.fam, a.starters[0]]));
  const cappedFams = alloc.filter((a) => !a.relaxed);
  ok(cappedFams.every((a) => a.capped.every((r) => r.q <= Math.round(r.b * (1 + a.maxGrowth / 100)))), 'حد النمو بيتحترم في الفاميلي اللي الحد كفاية لها', cappedFams.map((a) => a.fam));
  ok(alloc.filter((a) => a.relaxed).length > 0, 'الفاميلي اللي تارجتها أكبر من حد النمو بتتعلم على إنها ماشية بالنسبة', alloc.filter((a) => a.relaxed).map((a) => a.fam));

  // تعديل خلية: الإجماليات تفضل مظبوطة والخلية تفضل زي ما اتكتبت
  const edit = await p.evaluate(() => {
    const api = window.erpTarget2027;
    const before = api.plan().matrix.map((r) => r.slice());
    const next = api.rebalance(0, 0, 300);
    if (!next) return { failed: true };
    return { failed: false, cell: next[0][0], rows: next.map((r) => r.reduce((a, c) => a + c, 0)), cols: Array.from({ length: 12 }, (_, j) => next.reduce((s, r) => s + r[j], 0)), changed: next.flat().filter((v, i) => v !== before.flat()[i]).length };
  });
  ok(!edit.failed && edit.cell === 300, 'تعديل خلية لـ300 بيتنفّذ زي ما هو', edit);
  ok(JSON.stringify(edit.rows) === JSON.stringify(FT) && JSON.stringify(edit.cols) === JSON.stringify(MT), 'وبعد التعديل كل فاميلي وكل شهر لسه على أرقامهم', { rows: edit.rows, cols: edit.cols });
  ok(edit.changed > 1 && edit.changed < 72, 'التوازن اتوزّع على خلايا تانية مش على خلية واحدة', edit.changed);

  // تعديل من الشاشة نفسها + الحفظ + استعادة الخطة الأصلية
  const ui = await p.evaluate(async () => {
    const inp = document.querySelector('.p27cell[data-f="1"][data-m="1"]');
    inp.value = '40';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    const saved = JSON.parse(localStorage.getItem('erp_target_2027') || '{}');
    const cell = saved.matrix ? saved.matrix[1][1] : null;
    const totalTxt = document.querySelector('#p27PlanNote').textContent;
    return { cell, totalTxt, stored: !!saved.matrix };
  });
  ok(ui.stored && ui.cell === 40, 'التعديل من الشاشة بيتحفظ في مفتاح الخطة الجديد', ui);
  ok(/5,090/.test(ui.totalTxt), 'وسطر الإجمالي لسه 5,090 بعد التعديل', ui.totalTxt);

  const reset = await p.evaluate(async () => {
    document.getElementById('p27Reset').click();
    await new Promise((r) => setTimeout(r, 500));
    const m = window.erpTarget2027.plan().matrix;
    return { cell: m[1][1], ok: window.erpTarget2027.marginsOk() };
  });
  ok(reset.cell !== 40 && reset.ok, 'استعادة الخطة الأصلية بترجّع أرقام الملف والإجماليات مظبوطة', reset);

  // الخطة مقابل الفعلي: المسلَّم في يناير 2027
  const actual = await p.evaluate(() => {
    const sel = document.getElementById('p27Month');
    sel.value = '2027-01';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    const rows3 = [...document.querySelectorAll('#p27ActualTbl tbody tr')].map((tr) => [...tr.children].map((c) => c.textContent.trim()));
    const total = [...document.querySelectorAll('#p27ActualTbl tfoot th')].map((c) => c.textContent.trim());
    return { rows: rows3.length, first: rows3[0], total, hasActual: rows3.some((r) => r[3] === '20') };
  });
  ok(actual.rows > 0, 'جدول الخطة مقابل الفعلي بيترسم', actual.rows);
  ok(actual.hasActual, 'المسلَّم فعلاً في يناير 2027 ظاهر (20 قطعة للتاجر الأول)', actual.first);
  ok(Number(String(actual.total[3]).replace(/,/g, '')) >= 20, 'إجمالي الفعلي بيجمع صح', actual.total);

  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\ntarget-2027: ${pass} ok, ${fail} fail`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
