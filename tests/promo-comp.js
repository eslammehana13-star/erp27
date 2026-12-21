// تعويض العروض: المخزون قبل العرض + اللي اتباع خلال العرض + السقف + الاعتماد
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

const seed = () => {
  localStorage.clear();
  const now = new Date().toISOString();
  localStorage.setItem('erp_customers', JSON.stringify([
    { id: 'c1', name: 'المملوك', code: '8200100014', createdAt: now, category: 'تجارة', payType: 'credit', discountRate: 0, changeLog: [] },
    { id: 'c2', name: 'الشرق', code: '8200100015', createdAt: now, category: 'تجارة', payType: 'credit', discountRate: 0, changeLog: [] },
  ]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'HGV1F8Y52S', name: 'بوتاجاز', basePrice: 52900, createdAt: now, category: 'MDA | بوتاجازات' }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014', '8200100015'], promos: [{ id: 'pr1', sku: 'HGV1F8Y52S', rrp: 52900, promo: 47900, from: '2026-12-01', to: '2026-12-20', label: 'عرض' }] }));
  // سيل أوت التاجر (مبيعاته للمستهلك) هو مصدر «اللي اتباع» — مش تسليماتنا له
  localStorage.setItem('erp_sellout', JSON.stringify([
    { id: 's1', type: 'add', cc: '8200100014', sku: 'HGV1F8Y52S', qty: 4, date: '2026-12-05' },
    { id: 's2', type: 'add', cc: '8200100015', sku: 'HGV1F8Y52S', qty: 9, date: '2026-12-10' },
    { id: 's3', type: 'add', cc: '8200100014', sku: 'HGV1F8Y52S', qty: 7, date: '2026-12-25' },
  ]));
  localStorage.setItem('erp_sales_orders', JSON.stringify([
    { id: 'o1', createdAt: now, customerId: 'c1', date: '2026-12-05', invoiceNo: '1', status: 'delivered', discountRate: 0, total: 0, items: [{ productId: 'p1', qty: 4, unitPrice: 47900, status: 'delivered', deliveredAt: '2026-12-05' }] },
    { id: 'o2', createdAt: now, customerId: 'c2', date: '2026-12-10', invoiceNo: '2', status: 'delivered', discountRate: 0, total: 0, items: [{ productId: 'p1', qty: 9, unitPrice: 47900, status: 'delivered', deliveredAt: '2026-12-10' }] },
    { id: 'o3', createdAt: now, customerId: 'c1', date: '2026-12-25', invoiceNo: '3', status: 'delivered', discountRate: 0, total: 0, items: [{ productId: 'p1', qty: 7, unitPrice: 47900, status: 'delivered', deliveredAt: '2026-12-25' }] },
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
  await p.goto(BASE + '/promos.html', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 600));

  const base = await p.evaluate(async () => {
    const m = await import('./promo-comp.js?v=r1');
    const d = m.compRows('pr1');
    return { diff: d.diff, rows: d.rows.map((r) => ({ n: r.name, sold: r.sold, opening: r.opening, comp: r.comp })), totals: d.totals };
  });
  ok(base.diff === 5000, 'فرق السعر = سعر اللست − سعر العرض', base.diff);
  ok(base.rows.find((r) => r.n === 'المملوك').sold === 4, 'اللي اتباع بيتحسب جوه فترة العرض بس (7 بره الفترة مش محسوبة)', base.rows);
  ok(base.totals.missing === 2 && base.totals.comp === 0, 'من غير مخزون بداية مفيش تعويض ومفيش حساب وهمي', base.totals);

  const capped = await p.evaluate(async () => {
    const m = await import('./promo-comp.js?v=r1');
    m.setOpening('pr1', 'c1', 3);
    m.setOpening('pr1', 'c2', 10);
    const d = m.compRows('pr1');
    return { rows: d.rows.map((r) => ({ n: r.name, opening: r.opening, sold: r.sold, capped: r.capped, comp: r.comp })), totals: d.totals };
  });
  const m1 = capped.rows.find((r) => r.n === 'المملوك'), s1 = capped.rows.find((r) => r.n === 'الشرق');
  ok(m1 && m1.capped === 3 && m1.comp === 15000, 'السقف = مخزون بداية العرض (4 اتباع، 3 في المخزون → 3×5000)', m1);
  ok(s1 && s1.capped === 9 && s1.comp === 45000, 'لو اللي اتباع أقل من المخزون، بيتحسب اللي اتباع', s1);
  ok(capped.totals.comp === 60000, 'الإجمالي مجموع التعويضات', capped.totals);

  const approved = await p.evaluate(async () => {
    const m = await import('./promo-comp.js?v=r1');
    m.approveComp('pr1', { at: '2026-12-21T10:00:00.000Z', total: 60000, dealers: 2, sold: 13, rows: [] });
    const a = m.approvedOf('pr1');
    return { total: a && a.total, locked: !!a };
  });
  ok(approved.locked && approved.total === 60000, 'الاعتماد بيتسجل في السجل', approved);

  // الواجهة: التاب بيرسم وبيقفل المدخلات بعد الاعتماد
  await p.evaluate(() => { const t = document.querySelector('[data-tab="t_comp"]'); if (t) t.click(); });
  await new Promise((r) => setTimeout(r, 500));
  const ui = await p.evaluate(() => ({
    rows: document.querySelectorAll('#cpOut tbody tr').length,
    inputs: document.querySelectorAll('#cpOut [data-cp-open]').length,
    disabled: [...document.querySelectorAll('#cpOut [data-cp-open]')].every((i) => i.disabled),
    approveDisabled: (document.getElementById('cpApprove') || {}).disabled,
  }));
  ok(ui.rows === 2 && ui.inputs === 2, 'تاب التعويض بيرسم صف لكل تاجر', ui);
  ok(ui.disabled === true && ui.approveDisabled === true, 'بعد الاعتماد المدخلات والزرار بيتقفلوا', ui);

  ok(!errs.length, 'مفيش أخطاء JS', errs);
  await b.close();
  console.log((fail ? 'FAILURES' : 'ALL PASS') + ` — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
