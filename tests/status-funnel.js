// التراكمي بالحالات في «تارجت الشهر»: مسلَّم + كونفيرمد + إنكونفيرمد + ريليزد، ونسبهم من هدف الشهر.
const PP = process.env.PP_DIR || '/tmp/pp';
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const pp = require(PP + '/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

const seed = () => {
  localStorage.clear();
  const now = new Date().toISOString();
  localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'المملوك', code: '8200100014', createdAt: '2026-11-01T10:00:00.000Z', category: 'تجارة', payType: 'credit', discountRate: 0, changeLog: [] }]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', createdAt: now, name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'MDA | بوتاجازات' }]));
  const o = (id, st, date, extra = {}) => ({ id, createdAt: now, customerId: 'c1', date, invoiceNo: id, orderNumber: '', status: st === 'delivered' ? 'delivered' : 'confirmed', discountRate: 0, total: 11400, items: [{ productId: 'p1', qty: 1, unitPrice: 11400, status: st, ...(st === 'delivered' ? { deliveredAt: date } : {}) }], ...extra });
  localStorage.setItem('erp_sales_orders', JSON.stringify([
    o('o1', 'delivered', '2026-12-05'),
    o('o2', 'confirmed', '2026-12-10'),
    o('o3', 'unconfirmed', '2026-12-11'),
    o('o4', 'release', '2026-12-12'),
    o('o5', 'delivered', '2026-11-20'),   // شهر تاني: مايتحسبش
  ]));
  localStorage.setItem('erp_monthly_kpis', JSON.stringify([{ id: 'k1', period: '2026-12', name: 'Total Value', metricType: 'total_value', category: null, weight: 100, targetValue: 40000, deductionPercent: 0, onlyDelivered: true, minFamilies: 4, vatRate: 14, manualPercent: null }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014'] }));
};

(async () => {
  const b = await pp.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1400, height: 950 });
  p.on('dialog', async (d) => await d.accept());
  const errs = []; p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate(seed);
  await p.goto(BASE + '/targets-month.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => { const el = document.getElementById('dash_period'); if (el) { el.value = '2026-12'; el.dispatchEvent(new Event('change', { bubbles: true })); } });
  await new Promise((r) => setTimeout(r, 900));

  const data = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    return { parts: f.parts, target: f.target, rows: f.rows.map((r) => ({ key: r.key, value: Math.round(r.value), pct: r.pct === null ? null : Math.round(r.pct), qty: r.qty })), total: { value: Math.round(f.total.value), pct: Math.round(f.total.pct), capped: f.total.capped }, box: (document.getElementById('statusFunnel') || {}).innerText || '' };
  });
  ok(Math.round(data.parts.delivered) === 10000 && Math.round(data.parts.confirmed) === 10000 && Math.round(data.parts.unconfirmed) === 10000 && Math.round(data.parts.release) === 10000, 'كل حالة بتتحسب لوحدها (صافي بعد الضريبة، والشهر التاني مش داخل)', data.parts);
  ok(data.target === 40000, 'هدف الشهر = مجموع أهداف مؤشرات القيمة', data.target);
  ok(data.rows.map((r) => r.key).join(',') === 'unconfirmed,confirmed,release,delivered', 'الترتيب: إنكونفيرمد ← كونفيرمد ← ريليزد ← مسلَّم', data.rows.map((r) => r.key));
  ok(data.rows.every((r) => r.value === 10000 && r.pct === 25), 'كل صف بنسبته من الهدف (25%)', data.rows);
  ok(data.total.value === 40000 && data.total.pct === 100 && !data.total.capped, 'الإجمالي = كل الشهر (100%)', data.total);
  // السقف 150%: نكبّر قيمة المسلَّم لـ 3 أضعاف الهدف
  const cap = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const all = JSON.parse(localStorage.getItem('erp_sales_orders'));
    all.find((o) => o.id === 'o1').items[0].qty = 12;   // 12 × 11400 ≈ 120,000 صافي
    localStorage.setItem('erp_sales_orders', JSON.stringify(all));
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    return { delivered: f.rows.find((r) => r.key === 'delivered'), total: f.total, cap: f.cap };
  });
  ok(cap.delivered.pct === 150 && cap.delivered.capped && Math.round(cap.delivered.rawPct) === 300, 'النسبة بتتقصّ عند 150% والرقم الخام بيرجع 300%', cap.delivered);
  ok(cap.total.pct === 150 && cap.total.capped, 'نفس السقف على الإجمالي', cap.total);
  ok(data.box.includes('كونفيرمد') && data.box.includes('25%') && data.box.includes('100%'), 'الكارت ظاهر في اللوحة بالأرقام', data.box.slice(0, 200));

  // عرض السقف جوه الصفحة: بعد تكبير المسلَّم، النص لازم يقول 150% وخام 300%
  await p.evaluate(() => { const el = document.getElementById('dash_period'); el.value = '2026-12'; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await new Promise((r) => setTimeout(r, 700));
  const capBox = await p.evaluate(() => (document.getElementById('statusFunnel') || {}).innerText || '');
  ok(capBox.includes('150%') && capBox.includes('خام') && capBox.includes('السقف'), 'الكارت بيعرض السقف والرقم الخام', capBox.slice(0, 300));

  // شهر من غير هدف: النسبة تظهر «—» مش رقم وهمي
  const noTarget = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const f = m.getMonthStatusFunnel('2026-11', { vatRate: 14 });
    return { target: f.target, pct: f.total.pct, raw: f.total.rawPct, capped: f.total.capped };
  });
  ok(noTarget.target === 0 && noTarget.pct === null && noTarget.raw === null && !noTarget.capped, 'شهر من غير هدف: النسبة «—» مش رقم', noTarget);

  // مؤشر إجمالي + مؤشر فئة في نفس الشهر: الهدف مايتعدّش مرتين
  const noDouble = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const k = JSON.parse(localStorage.getItem('erp_monthly_kpis'));
    k.push({ id: 'k2', period: '2026-12', name: 'MDA', metricType: 'category_value', category: 'MDA', weight: 50, targetValue: 60000, deductionPercent: 0, onlyDelivered: true, minFamilies: 4, vatRate: 14, manualPercent: null });
    localStorage.setItem('erp_monthly_kpis', JSON.stringify(k));
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    return { target: f.target, source: f.targetSource };
  });
  ok(noDouble.target === 40000 && noDouble.source.length === 1, 'وجود مؤشر فئة مع مؤشر الإجمالي ما بيعدّش الهدف مرتين', noDouble);

  // فئات بس (من غير مؤشر إجمالي): الهدف يفضل مجموعها — السلوك القديم ما اتكسرش
  const catOnly = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const k = JSON.parse(localStorage.getItem('erp_monthly_kpis')).filter((x) => x.metricType !== 'total_value');
    k.push({ id: 'k3', period: '2026-12', name: 'بوتاجازات', metricType: 'category_value', category: 'بوتاجازات', weight: 50, targetValue: 20000, deductionPercent: 0, onlyDelivered: true, minFamilies: 4, vatRate: 14, manualPercent: null });
    localStorage.setItem('erp_monthly_kpis', JSON.stringify(k));
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    return { target: f.target, sources: f.targetSource.length };
  });
  ok(catOnly.target === 80000 && catOnly.sources === 2, 'مؤشرات فئات بس: الهدف = مجموعها', catOnly);

  // قاعدة الوزن: السكور الموزون بيظهر في الكارت ومصدره نفس دالة السكور الشهرية
  const weighted = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const k = JSON.parse(localStorage.getItem('erp_monthly_kpis'));
    k.push({ id: 'k4', period: '2026-12', name: 'بوتاجاز قطع', metricType: 'category_count', category: 'بوتاجازات', weight: 20, targetValue: 190, deductionPercent: 0, onlyDelivered: false, minFamilies: 4, vatRate: 14, manualPercent: null });
    localStorage.setItem('erp_monthly_kpis', JSON.stringify(k));
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    const sc = m.getMonthlyScorecard('2026-12');
    return { score: f.score, overall: sc.overallScore, weight: sc.totalWeight };
  });
  ok(weighted.score && weighted.score.overall === weighted.overall && weighted.score.weight === weighted.weight, 'السكور الموزون في الكارت = سكور الشهر (وزن × تحقيق)', weighted);
  // التعليم على الحالات: الإجمالي بيتحسب من المعلَّم بس (عرض بس)
  // نعيد تحميل الصفحة الأول عشان الكارت يترسم على نفس حالة البيانات اللي هنقارن بيها
  await p.goto(BASE + '/targets-month.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => { const el = document.getElementById('dash_period'); if (el) { el.value = '2026-12'; el.dispatchEvent(new Event('change', { bubbles: true })); } });
  await new Promise((r) => setTimeout(r, 800));
  const checks = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    const totalText = () => { const rows = [...document.querySelectorAll('#statusFunnel tbody tr')]; return rows[rows.length - 1].innerText.replace(/\s+/g, ' '); };
    const before = totalText();
    const boxes = [...document.querySelectorAll('#statusFunnel .fn-chk')];
    const allChecked = boxes.length === 4 && boxes.every((b) => b.checked);
    // نشيل ريليزد ومسلَّم
    ['release', 'delivered'].forEach((k) => { const b = document.querySelector(`#statusFunnel .fn-chk[data-key="${k}"]`); b.checked = false; b.dispatchEvent(new Event('change', { bubbles: true })); });
    const after = totalText();
    // نرجّع الكل ونشوف إن الإجمالي رجع زي الأول
    boxes.forEach((b) => { b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); });
    const back = totalText();
    const keep = f.parts.unconfirmed + f.parts.confirmed;
    const expectPct = Math.min((keep / f.target) * 100, f.cap);
    return { before, after, back, allChecked, expectPct: Math.round(expectPct * 10) / 10, count: boxes.length };
  });
  ok(checks.count === 4 && checks.allChecked, 'كل حالة جنبها مربع تعليم ومعلّم افتراضيًا', checks);
  ok(checks.before !== checks.after && checks.after.includes(`${checks.expectPct}%`) && checks.after.includes('2 من 4'), 'الإجمالي بيتغير حسب المعلَّم (إنكونفيرمد + كونفيرمد = نسبتهما)', checks);
  ok(checks.back === checks.before, 'لما نعلّم الكل الإجمالي بيرجع زي الأول', checks);

  // صفر معلَّم: الإجمالي صفر ونسبته 0% والنص يقول 0 من 4
  const noneSel = await p.evaluate(() => {
    [...document.querySelectorAll('#statusFunnel .fn-chk')].forEach((b) => { b.checked = false; b.dispatchEvent(new Event('change', { bubbles: true })); });
    const rows = [...document.querySelectorAll('#statusFunnel tbody tr')];
    const cells = rows[rows.length - 1].querySelectorAll('td');
    return { text: rows[rows.length - 1].innerText.replace(/\s+/g, ' '), pct: cells[3].innerText.trim(), val: cells[2].innerText.trim() };
  });
  ok(noneSel.text.includes('0 من 4') && /^0%$/.test(noneSel.pct) && /^0$/.test(noneSel.val.replace(/,/g, '')), 'مفيش حاجة معلَّمة: الإجمالي صفر و0%', noneSel);

  // الإجمالي المعلَّم (كل الحالات) = total اللي راجع من الدالة — مصدر حساب واحد
  const sameAsTotal = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const f = m.getMonthStatusFunnel('2026-12', { vatRate: 14 });
    const t = f.totalOfStatuses(f.rows.map((r) => r.key));
    return { value: t.value, total: f.total.value, pct: t.pct, totalPct: f.total.pct };
  });
  ok(sameAsTotal.value === sameAsTotal.total && sameAsTotal.pct === sameAsTotal.totalPct, 'إجمالي المعلَّم = total الدالة (نفس الحساب والسقف)', sameAsTotal);

  // قاعدة إسلام: مفيش حاجة بتتحسب أكتر من 150% — السكور الموزون كمان بيتقصّ عند 150
  const capTest = await p.evaluate(async () => {
    const raw = JSON.parse(localStorage.getItem('erp_monthly_kpis'));
    const saved = JSON.parse(JSON.stringify(raw));
    const settings = localStorage.getItem('erp_settings');
    const base = settings ? JSON.parse(settings) : {};
    const m = await import('./erp-data-layer.js');
    const idx = raw.findIndex((k) => k.period === '2026-12');
    raw[idx].targetValue = 5000; localStorage.setItem('erp_monthly_kpis', JSON.stringify(raw));
    const pick = (sc) => sc.kpis.find((k) => k.targetValue === 5000);
    const sc = m.getMonthlyScorecard('2026-12'); const k = pick(sc);
    const open = { percentage: k.percentage, weight: k.weight, weighted: k.weightedScore, overall: sc.overallScore, maxOverall: 1.5 * sc.totalWeight };
    // مع خيار «حد أقصى 100%» مفعّل، السقف يبقى 100
    localStorage.setItem('erp_settings', JSON.stringify({ ...base, targetCap100: true }));
    const sc100 = m.getMonthlyScorecard('2026-12'); const k100 = pick(sc100);
    const capped = { weighted: k100.weightedScore, weight: k100.weight, overall: sc100.overallScore, maxOverall: 1 * sc100.totalWeight };
    localStorage.setItem('erp_monthly_kpis', JSON.stringify(saved));
    if (settings === null) localStorage.removeItem('erp_settings'); else localStorage.setItem('erp_settings', settings);
    return { open, capped };
  });
  ok(capTest.open.percentage > 150 && capTest.open.weighted === Math.round(1.5 * capTest.open.weight * 100) / 100, `السكور بيتقصّ عند 150% لما الإنجاز يعدّيها (الإنجاز ${capTest.open.percentage}%)`, capTest.open);
  ok(capTest.capped.weighted === Math.round(1 * capTest.capped.weight * 100) / 100, 'خيار «حد أقصى 100%» بيسقّف السكور عند 100%', capTest.capped);
  const capText = await p.evaluate(() => { const t = document.getElementById('statusFunnel').parentElement.innerText; const m = t.match(/بحد أقصى (\d+)%/); return { cap: m ? m[1] : null, scoreCap: (window.__fscoreCap === undefined ? null : window.__fscoreCap) }; });
  ok(capText.cap === '150', 'نص الكارت بيقول السقف الفعلي (150% لما الخيار مقفول)', capText);

  // رجّع تعليم الكل قبل اللقطة عشان الصورة تعكس الحالة الطبيعية مش حالة الصفر
  await p.evaluate(() => { [...document.querySelectorAll('#statusFunnel .fn-chk')].forEach((b) => { b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); }); });
  ok(!errs.length, 'مفيش أخطاء JS', errs);
  await p.evaluate(() => { const el = document.getElementById('statusFunnel'); el.closest('.card').scrollIntoView(); });
  await new Promise((r) => setTimeout(r, 400));
  await p.screenshot({ path: '/tmp/funnel.png', clip: await p.evaluate(() => { const r = document.getElementById('statusFunnel').closest('.card').getBoundingClientRect(); return { x: Math.max(r.x - 8, 0), y: Math.max(r.y - 8, 0), width: Math.min(r.width + 16, 1400), height: Math.min(r.height + 16, 900) }; }) });
  await b.close();
  console.log((fail ? 'FAILURES' : 'ALL PASS') + ` — ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
