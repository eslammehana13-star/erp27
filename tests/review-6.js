// مراجعة كلود على 11ec633: الستة عيوب.
// 1) شهر التارجت = نصيب من التوزيع السنوي مش توزيع جديد. 2) الناقص بيُجمع بالموجب بس والزيادة بتظهر.
// 3) تعديل العقد مبيضيّعش الفوكس. 4) خانة فاضية مش بتتحول لصفر. 5) المسلَّم بيتحسب على أوسع مدة.
// 6) ترحيل الطلبيات مبيلمسش سطر حالته متسجلة (release/returned).
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FT = [1537, 388, 340, 499, 978, 1348];

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 900 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { errs.push('DIALOG ' + d.message().slice(0, 50)); await d.accept(); });

  // ===== 6) الترحيل =====
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  const mig = await p.evaluate(async () => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c0', createdAt: now, name: 'تاجر', code: '8200100014', payType: 'credit', category: 'تجارة', creditLimit: 0, discountRate: 0, checkDays: 30, changeLog: [] }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: now, name: 'بوتاجاز', sku: 'HGV1F8Y52S', basePrice: 10000, category: 'MDA | بوتاجازات', unit: 'قطعة' }]));
    const base = { createdAt: now, customerId: 'c0', date: '2026-05-10', invoiceNo: '1', orderNumber: '', status: 'delivered', discountRate: 0, total: 0 };
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      // سطر حالته release ومفيش حالة على التاني: التاني بس اللي بيترحّل
      { ...base, id: 'o1', items: [{ productId: 'p1', qty: 999, unitPrice: 10000, status: 'release' }, { productId: 'p1', qty: 5, unitPrice: 10000 }] },
      // مرتجع صريح مبيتحولش
      { ...base, id: 'o2', items: [{ productId: 'p1', qty: 7, unitPrice: 10000, status: 'returned' }] },
      // طلبية قديمة من غير أي حالة على الأصناف: دي اللي الترحيل اتعمل عشانها
      { ...base, id: 'o3', items: [{ productId: 'p1', qty: 4, unitPrice: 10000 }] },
    ]));
    const m = await import('./erp-data-layer.js?v=rz2');
    m.initStorage();
    const after = JSON.parse(localStorage.getItem('erp_sales_orders'));
    const byId = (id) => after.find((o) => o.id === id);
    const lines = m.getDeliveredLines ? m.getDeliveredLines() : null;
    return {
      o1: byId('o1').items.map((x) => x.status), o2: byId('o2').items.map((x) => x.status), o3: byId('o3').items.map((x) => x.status),
      deliveredQty: lines ? lines.filter((l) => l.productId === 'p1').reduce((s, l) => s + (l.qty || 0), 0) : null,
    };
  });
  ok(mig.o1[0] === 'release', 'سطر حالته release مبيتحوّلش لمسلَّم', mig.o1);
  ok(mig.o1[1] === 'delivered', 'السطر اللي من غير حالة في نفس الطلبية بيترحّل (السلوك القديم محفوظ)', mig.o1);
  ok(mig.o2[0] === 'returned', 'سطر المرتجع مبيتحوّلش لمسلَّم', mig.o2);
  ok(mig.o3[0] === 'delivered', 'الطلبية القديمة اللي أصنافها من غير حالة بتترحّل زي الأول', mig.o3);

  // ===== 1 + 2) التارجت: الشهور = نصيب من السنوي، والناقص بالموجب =====
  await p.goto(BASE + '/targets.html', { waitUntil: 'networkidle2' });
  await sleep(2200);
  const monthly = await p.evaluate(() => {
    const api = window.erpTarget2027, plan = api.plan();
    const out = { sums: [], maxOverYear: 0, years: [] };
    for (let m = 0; m < 12; m++) {
      const rows = api.monthlyAllocation(m);
      const byFam = [0, 1, 2, 3, 4, 5].map((f) => rows.filter((r) => r.famIdx === f).reduce((s, r) => s + r.plan, 0));
      const monthCol = [0, 1, 2, 3, 4, 5].map((f) => plan.matrix[f][m]);
      out.sums.push({ byFam, monthCol });
      rows.forEach((r) => { if (r.plan > r.yearQty) out.maxOverYear = Math.max(out.maxOverYear, r.plan - r.yearQty); });
    }
    // مجموع الشهور لكل تاجر/فاميلي = توزيعه السنوي
    const yearly = api.yearAllocation().rows;
    const perDealer = new Map();
    for (let m = 0; m < 12; m++) api.monthlyAllocation(m).forEach((r) => { const k = r.dealer.id + '|' + r.fam; perDealer.set(k, (perDealer.get(k) || 0) + r.plan); });
    out.yearMismatch = yearly.filter((r) => (perDealer.get(r.dealer.id + '|' + r.fam) || 0) !== r.qty).map((r) => [r.dealer.code, r.fam, r.qty, perDealer.get(r.dealer.id + '|' + r.fam)]);
    out.short = api.shortfallOf([{ shortfall: 100 }, { shortfall: -40 }, { shortfall: 7 }]);
    out.surplus = api.surplusOf([{ shortfall: 100 }, { shortfall: -40 }]);
    out.kpi = [...document.querySelectorAll('#p27Kpis .kpi')].map((k) => k.querySelector('.label').textContent + '=' + k.querySelector('.value').textContent);
    return out;
  });
  ok(monthly.sums.every((s) => s.byFam.every((v, f) => v <= s.monthCol[f])), 'شهر أي فاميلي مبيعدّيش خطة الشهر (مفيش تكرار للتوزيع السنوي)', monthly.sums.slice(0, 2));
  ok(monthly.maxOverYear === 0, 'نصيب الشهر مبيعدّيش نصيب السنة لنفس التاجر', monthly.maxOverYear);
  ok(monthly.yearMismatch.length === 0, 'مجموع الشهور الـ12 لكل تاجر = توزيعه السنوي بالظبط', monthly.yearMismatch.slice(0, 3));
  ok(monthly.short === 107 && monthly.surplus === 40, 'الناقص بيُجمع بالموجب بس والزيادة بتتحسب لوحدها', { s: monthly.short, p: monthly.surplus });
  ok(monthly.kpi.some((t) => /فاميلي فيها ناقص/.test(t)) && monthly.kpi.some((t) => /زيادة عن الخطة/.test(t)), 'الكروت فيها «فاميلي فيها ناقص» و«زيادة عن الخطة»', monthly.kpi);

  // السقف مش ماسك: مجموع كل شهر = عمود الخطة بالظبط
  const exact = await p.evaluate(async () => {
    const g = document.getElementById('p27Growth'); g.value = '5000'; g.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 600));
    const api = window.erpTarget2027, plan = api.plan();
    const yearly = api.yearAllocation();
    const famAlloc = [0, 1, 2, 3, 4, 5].map((f) => yearly.rows.filter((r) => r.famIdx === f).reduce((s, r) => s + r.qty, 0));
    const famPlan = [1537, 388, 340, 499, 978, 1348];
    const yearSum = [0, 0, 0, 0, 0, 0];
    const colBad = [];
    for (let m = 0; m < 12; m++) {
      const rows = api.monthlyAllocation(m);
      for (let f = 0; f < 6; f++) {
        const got = rows.filter((r) => r.famIdx === f).reduce((s, r) => s + r.plan, 0);
        yearSum[f] += got;
        // لو التوزيع السنوي مساوي للخطة، كل شهر لازم يساوي عمود الخطة بالظبط
        if (famAlloc[f] === famPlan[f] && got !== plan.matrix[f][m]) colBad.push([f, m, got, plan.matrix[f][m]]);
      }
    }
    return { colBad, yearSum, famAlloc, famPlan };
  });
  ok(exact.colBad.length === 0, 'لما السقف مش ماسك والتوزيع السنوي = الخطة: كل شهر = عمود الخطة بالظبط', exact.colBad.slice(0, 3));
  ok(exact.yearSum.every((v, f) => v === exact.famAlloc[f]), 'ومجموع شهور كل فاميلي = التوزيع السنوي بتاعها (مفيش قطعة ضايعة ولا مكررة)', exact.yearSum);

  // ===== 3 + 4 + 5) صفحة العقود =====
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c0', createdAt: now, name: 'تاجر 1', code: '8200100014', payType: 'credit', category: 'تجارة', creditLimit: 500000, discountRate: 8, checkDays: 30, changeLog: [] }, { id: 'c1', createdAt: now, name: 'تاجر 2', code: '8200100021', payType: 'credit', category: 'تجارة', creditLimit: 700000, discountRate: 9, checkDays: 60, changeLog: [] }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: now, name: 'بوتاجاز', sku: 'HGV1F8Y52S', basePrice: 20000, category: 'MDA | بوتاجازات', unit: 'قطعة' }]));
    localStorage.setItem('erp_stock_status_log', JSON.stringify([{ id: 'a1', createdAt: now, batch: now, productId: 'p1', atp: 900, incoming: 0, orders: 0, remaining: 900, pxxGroup: '', note: '', date: now }]));
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      // تسليم في 2024 (عقد هيبدأ 2024) + تسليم في 2027
      { id: 'o24', createdAt: now, customerId: 'c0', date: '2024-03-10', invoiceNo: '10', orderNumber: '', status: 'delivered', discountRate: 0, total: 0, items: [{ productId: 'p1', qty: 6, unitPrice: 20000, status: 'delivered', deliveredAt: '2024-03-12' }] },
      { id: 'o27', createdAt: now, customerId: 'c0', date: '2027-02-10', invoiceNo: '11', orderNumber: '', status: 'delivered', discountRate: 0, total: 0, items: [{ productId: 'p1', qty: 9, unitPrice: 20000, status: 'delivered', deliveredAt: '2027-02-12' }] },
    ]));
    localStorage.setItem('erp_dealer_contracts', JSON.stringify({ c0: { from: '2024-01-01', to: '2024-12-31', cookers: 20, note: '', updatedAt: now } }));
  });
  await p.goto(BASE + '/contracts.html', { waitUntil: 'networkidle2' });
  await sleep(1800);

  const focus = await p.evaluate(async () => {
    const tr = document.querySelector('#ckTbl tbody tr[data-cid="c0"]');
    const inp = tr.querySelector('input[data-k="note"]');
    inp.focus(); inp.value = 'بند جديد';
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    const active = document.activeElement;
    const after = document.querySelector('#ckTbl tbody tr[data-cid="c0"] input[data-k="note"]');
    return { focused: active && active.dataset && active.dataset.k, sameNode: active === after, value: after ? after.value : null, saved: document.querySelector('#ckTbl tbody tr[data-cid="c0"]').className };
  });
  ok(focus.focused === 'note' && focus.sameNode, 'بعد حفظ الملاحظات الفوكس فضل في نفس الخانة (مش بيضيع)', focus);
  ok(focus.value === 'بند جديد', 'والقيمة اللي كتبتها ظاهرة زي ما هي', focus.value);

  const empty = await p.evaluate(async () => {
    const tr = document.querySelector('#ckTbl tbody tr[data-cid="c0"]');
    const inp = tr.querySelector('input[data-f="checkDays"]');
    const before = JSON.parse(localStorage.getItem('erp_customers')).find((c) => c.id === 'c0').checkDays;
    inp.value = ''; inp.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 400));
    const afterCust = JSON.parse(localStorage.getItem('erp_customers')).find((c) => c.id === 'c0');
    const shown = document.querySelector('#ckTbl tbody tr[data-cid="c0"] input[data-f="checkDays"]').value;
    return { before, after: afterCust.checkDays, shown };
  });
  ok(empty.after === empty.before && empty.after !== 0, 'مسح خانة مدة الدفع بيرجّع القيمة القديمة مش بيخزّن صفر', empty);

  const range = await p.evaluate(async () => {
    // عقد 2024: لازم يشوف التسليم المسلَّم في 2024
    const cells = [...document.querySelectorAll('#ckTbl tbody tr[data-cid="c0"] td')].map((c) => c.textContent.trim());
    const deliveredCell = cells[6];
    return { deliveredCell };
  });
  ok(/مسلَّم\s*6\b/.test(range.deliveredCell), 'المسلَّم في عقد 2024 بيتحسب (6 قطع) — المدة مش مقفولة على 2025+', range.deliveredCell);

  // ===== مراجعة تانية: عقد بتاريخ نهاية بس + العرض 1082 =====
  await p.evaluate(() => {
    const now = new Date().toISOString();
    localStorage.setItem('erp_dealer_contracts', JSON.stringify({ c0: { from: '', to: '2024-12-31', cookers: 10, note: '', updatedAt: now } }));
  });
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(1500);
  const onlyTo = await p.evaluate(() => {
    const tr = document.querySelector('#ckTbl tbody tr[data-cid="c0"]');
    return { cell: tr.children[6].textContent.replace(/\s+/g, ' ').trim() };
  });
  ok(/مسلَّم\s*6\b/.test(onlyTo.cell) && !/مسلَّم\s*0\b/.test(onlyTo.cell), 'عقد بتاريخ «إلى» بس بيحسب المسلَّم (6 قطع) مش صفر', onlyTo.cell);
  await p.setViewport({ width: 1082, height: 900 });
  await sleep(600);
  const fit = await p.evaluate(() => {
    const tbl = document.getElementById('ckTbl');
    const card = tbl.closest('.card');
    const inside = [...document.querySelectorAll('#ckTbl tbody tr[data-cid] input[data-k="from"], #ckTbl tbody tr[data-cid] input[data-k="to"]')]
      .map((i) => { const r = i.getBoundingClientRect(), c = card.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1; });
    return { cardOver: card.scrollWidth - card.clientWidth, tblOver: tbl.scrollWidth - tbl.clientWidth, pageW: document.documentElement.scrollWidth, allDatesInside: inside.length > 0 && inside.every(Boolean), dates: inside.length };
  });
  ok(fit.cardOver === 0 && fit.tblOver === 0, 'على 1082 بكسل (زوم 92% على 1366): جدول العقود جوّه الكارت من غير سكرول أفقي', fit);
  ok(fit.allDatesInside, 'وخانات «من» و«إلى» كلها ظاهرة جوّه الكارت — مش محتاجة سكرول', fit);

  // ===== البدايات غطّت الخطة =====
  await p.setViewport({ width: 1366, height: 900 });
  await p.goto(BASE + '/targets.html', { waitUntil: 'networkidle2' });
  await sleep(2000);
  const covered = await p.evaluate(async () => {
    const api = window.erpTarget2027, ds = api.yearAllocation().ds;
    const plan = api.plan();
    plan.starters = { [ds[0].id]: { FS90: 1537 } };
    localStorage.setItem('erp_target_2027', JSON.stringify(plan));
    location.href = location.pathname + '?r=' + Math.random();
    return true;
  });
  await sleep(2500);
  const coveredTxt = await p.evaluate(() => document.getElementById('p27FamSum').textContent);
  ok(/البدايات غطّت الخطة/.test(coveredTxt) && !/×0\.00/.test(coveredTxt), 'لما البدايات تغطي تارجت الفاميلي: «البدايات غطّت الخطة» بدل ×0.00 (−100%)', coveredTxt.slice(0, 90));

  ok(errs.filter((e) => /PAGEERROR|CONSOLE/.test(e)).length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\nreview-6: ${pass} ok, ${fail} fail`);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
