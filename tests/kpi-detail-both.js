// تفاصيل الكارت لازم تكون موجودة في حالتي اللوحة: KPIs محفوظة من «إعداد الشهر»، والحالة «المحقق بس»،
// وكارت Total Value لازم يكون له تفاصيل في الحالتين — وإجمالي التفاصيل = رقم الكارت.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف عرض', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(800);
  const seed = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz1');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 10, unitPrice: 70 }], date: '2026-03-05' });
    m.updateOrderItemStatus(o.id, 0, 'delivered', '2026-03-05');
    ['total_value', 'category_value', 'category_count', 'promo_value', 'manual_percent'].forEach((t, i) => m.addKpi({ name: 'K-' + t, metricType: t, period: '2026-03', weight: 10, targetValue: 100000, order: i, category: ['category_value', 'category_count'].includes(t) ? 'عام' : undefined, manualPercent: t === 'manual_percent' ? 50 : undefined }));
    return { total: Math.round(m.getPeriodTotalValue('2026-03') * 100) / 100 };
  });

  const read = () => p.evaluate(() => {
    const box = document.getElementById('dashDetails');
    const blocks = [...box.querySelectorAll('details')].map((d) => ({ open: d.open, title: d.querySelector('summary').textContent.trim(), text: d.textContent.replace(/\s+/g, ' ').trim() }));
    const notes = [...box.querySelectorAll(':scope > div.muted')].map((d) => d.textContent.replace(/\s+/g, ' ').trim());
    const tv = blocks.find((x) => /Total Value/.test(x.title)) || null;
    const nums = tv ? (tv.text.match(/-?[\d,]+(\.\d+)?/g) || []).map((s) => Number(s.replace(/,/g, ''))) : [];
    return { blocks, notes, tv, tvNumbers: nums, strip: [...document.querySelectorAll('#dashStrip .kpi')].map((d) => d.textContent.replace(/\s+/g, ' ').trim()) };
  });

  // ---------- 1) الحالة اللي فيها KPIs محفوظة ----------
  await p.goto(BASE + '/targets-month.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  await p.evaluate(() => { const el = document.getElementById('dash_period'); el.value = '2026-03'; el.dispatchEvent(new Event('change')); }); await sleep(700);
  const k = await read();
  ok(k.blocks.length === 5, 'كل كارت له بلوك تفاصيل في حالة الـKPIs (5 كروت)', k.blocks.map((x) => x.title));
  ok(k.blocks.every((x) => x.open), 'والبلوكات مفتوحة على الشاشة مش مخفية ورا سهم', k.blocks.map((x) => x.open));
  ok(!!k.tv, 'وكارت Total Value له بلوك تفاصيل', k.blocks.map((x) => x.title));
  ok(k.tvNumbers.some((n) => Math.abs(n - seed.total) < 0.5), 'وإجمالي تفاصيل Total Value = رقم الكارت', { tv: k.tv && k.tv.text, total: seed.total });
  ok(k.notes.length === 1 && /يدوي/.test(k.notes[0]), 'والكارت اليدوي بيقول إنه يدوي بدل ما يختفي', k.notes);

  // ---------- 2) الحالة «المحقق بس» (من غير KPIs) ----------
  await p.evaluate(() => localStorage.setItem('erp_monthly_kpis', JSON.stringify([])));
  await p.goto(BASE + '/targets-month.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  await p.evaluate(() => { const el = document.getElementById('dash_period'); el.value = '2026-03'; el.dispatchEvent(new Event('change')); }); await sleep(700);
  const a = await p.evaluate(() => {
    const box = document.getElementById('dashAchieved');
    const blocks = [...box.querySelectorAll('details')].map((d) => ({ open: d.open, title: d.querySelector('summary').textContent.trim(), text: d.textContent.replace(/\s+/g, ' ').trim() }));
    const tv = blocks.find((x) => /Total Value/.test(x.title)) || null;
    return { shown: getComputedStyle(box).display, blocks, tv, tvNumbers: tv ? (tv.text.match(/-?[\d,]+(\.\d+)?/g) || []).map((s) => Number(s.replace(/,/g, ''))) : [] };
  });
  ok(a.shown !== 'none' && a.blocks.length >= 4, 'الحالة «المحقق بس» فيها بلوكات تفاصيل', { shown: a.shown, n: a.blocks.length });
  ok(!!a.tv, 'وفيها كارت Total Value بتفاصيل كمان', a.blocks.map((x) => x.title));
  ok(a.tvNumbers.some((n) => Math.abs(n - seed.total) < 0.5), 'وإجمالي تفاصيل Total Value = الرقم اللي فوق', { tv: a.tv && a.tv.text, total: seed.total });
  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
