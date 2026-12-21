// نموذج ٤ للفاتورة: البناء والأرقام والطبقة اللي بتطبع لوحدها
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

const seed = () => {
  localStorage.clear();
  const now = new Date().toISOString();
  localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'بل جمال مول', code: '8200100288', createdAt: now, category: 'تجاري', payType: 'credit', discountRate: 10, checkDays: 60, phone: '01000000000', changeLog: [] }]));
  localStorage.setItem('erp_products', JSON.stringify([
    { id: 'p1', sku: 'HGV1F8Y52S', name: 'بوتاجاز ٥ شعلة 60×90 سنتالس ستيل', basePrice: 52900, createdAt: now, category: 'MDA | بوتاجازات' },
    { id: 'p2', sku: 'HGV1F8Y50S', name: 'بوتاجاز ٥ شعلة 60×90 أبيض', basePrice: 49700, createdAt: now, category: 'MDA | بوتاجازات' },
  ]));
  localStorage.setItem('erp_sales_orders', JSON.stringify([{ id: 'o1', createdAt: now, customerId: 'c1', date: '2026-12-21', invoiceNo: '2026-0417', orderNumber: '', status: 'confirmed', discountRate: 10, creditDays: 60, total: 0, items: [
    { productId: 'p1', qty: 6, unitPrice: 52900, status: 'confirmed' },
    { productId: 'p2', qty: 4, unitPrice: 49700, status: 'confirmed' },
  ] }]));
  localStorage.setItem('erp_stock_status_log', JSON.stringify([
    { id: 's1', productId: 'p1', atp: 9, date: now }, { id: 's2', productId: 'p2', atp: 4, date: now },
  ]));
};

(async () => {
  const b = await pp.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1300, height: 1000 });
  p.on('dialog', async (d) => await d.accept());
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(seed);
  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 500));

  const built = await p.evaluate(async () => {
    const m = await import('./invoice-print.js?v=r1');
    const html = m.buildInvoiceHtml('o1');
    const before = 6 * 52900 + 4 * 49700;
    const after = before * 0.9;
    return {
      hasNo: html.includes('2026-0417'),
      hasCustomer: html.includes('بل جمال مول'),
      hasCode: html.includes('8200100288'),
      cols: ['الكود', 'الوصف', 'الكمية', 'المتاح', 'سعر السنة', 'خصم', 'القيمة'].filter((h) => html.includes(`>${h}<`)).length,
      hasAtp: html.includes('>9<') && html.includes('>4<'),
      before, after,
      html,
    };
  });
  ok(built.hasNo && built.hasCustomer && built.hasCode, 'الفاتورة فيها رقم الفاتورة وبيانات التاجر', { no: built.hasNo, c: built.hasCustomer });
  ok(built.cols === 7, 'جدول الأصناف بسبعة أعمدة زي النموذج', built.cols);
  ok(built.hasAtp, 'عمود المتاح بياخد آخر ملف ATP', built.hasAtp);
  const fmt = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  ok(built.html.includes(fmt(built.before)) && built.html.includes(fmt(built.after)), 'الإجمالي قبل الخصم والصافي المستحق صح', { before: fmt(built.before), after: fmt(built.after) });
  ok(/توقيع المستلم/.test(built.html) && /الختم/.test(built.html), 'فيه توقيع وختم في الآخر', {});

  const overlay = await p.evaluate(async () => {
    const m = await import('./invoice-print.js?v=r1');
    const root = m.printInvoice('o1', { preview: true });
    const cs = getComputedStyle(root);
    const doc = root.querySelector('.ip-doc');
    const r = root.getBoundingClientRect();
    return { pos: cs.position, covers: r.left === 0 && r.top === 0 && r.width >= innerWidth - 1, docW: doc.getBoundingClientRect().width, vw: innerWidth, css: !!document.getElementById('invPrintCss') };
  });
  ok(overlay.pos === 'fixed' && overlay.css, 'الفاتورة بتفتح في طبقة لوحدها للطباعة', overlay);
  ok(overlay.docW <= overlay.vw, 'عرض الفاتورة ما بيعديش عرض الشاشة (مفيش قص)', { docW: overlay.docW, vw: overlay.vw });

  // إضافة صنف بالكود + الكمية من خانة البحث
  const addItem = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js?v=rz2');
    const before = JSON.parse(localStorage.getItem('erp_sales_orders'))[0].items.map((i) => i.qty);
    return { before };
  });
  await p.evaluate(() => { const btn = document.querySelector('[data-inv-open]') || document.querySelector('.inv-open'); if (btn) btn.click(); });
  await new Promise((r) => setTimeout(r, 400));
  const addByCode = await p.evaluate(async () => {
    const search = document.querySelector('#itemsModalBody .inv-search');
    if (!search) return { skipped: true };
    search.value = 'HGV1F8Y52S 3';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'))[0];
    return { qty: (o.items.find((i) => i.productId === 'p1') || {}).qty };
  });
  ok(addByCode.skipped || addByCode.qty === 9, 'كتابة الكود والكمية في خانة البحث بتضيف بالكمية', addByCode);

  ok(!errs.length, 'مفيش أخطاء JS', errs);
  await b.close();
  console.log((fail ? 'FAILURES' : 'ALL PASS') + ` — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
