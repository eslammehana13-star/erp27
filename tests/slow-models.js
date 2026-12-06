// الأصناف البطيئة: الكمية من آخر عدّ، آخر بيع لكل تاجر وصنف، تاريخ العدّ وقديمه، التجارة بس، والمدة اللي بيغيّرها.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', typeof v === 'string' ? v : JSON.stringify(v));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOT = process.env.SHOT || '/tmp/t/slow-models.png';
let fails = 0;
const ok = (c, label, extra) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };

const seed = {
  erp_products: [
    { id: 'p1', sku: 'M1', name: 'M1 — موديل واحد', basePrice: 1000, category: 'أجهزة|بوتاجاز' },
    { id: 'p2', sku: 'M2', name: 'M2 — موديل اتنين', basePrice: 500, category: 'أجهزة|بوتاجاز' },
    { id: 'p3', sku: 'M3', name: 'M3 — موديل تلاتة', basePrice: 2000, category: 'أجهزة|سخان' },
    { id: 'p4', sku: 'M4', name: 'M4 — موديل أربعة', basePrice: 300, category: 'أجهزة|سخان' },
  ],
  erp_customers: [
    { id: 'cA', name: 'تاجر أ', code: 'T01', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cB', name: 'تاجر ب', code: 'T02', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cX', name: 'بره التجارة', code: 'X99', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
  ],
  erp_dealer_stock: [
    { id: 's1', customerId: 'cA', productId: 'p1', qty: 10, date: '2026-11-01', createdAt: '2026-11-01T10:00:00Z' },
    { id: 's2', customerId: 'cA', productId: 'p2', qty: 4, date: '2026-12-01', createdAt: '2026-12-01T10:00:00Z' },
    { id: 's3', customerId: 'cA', productId: 'p3', qty: 2, date: '2026-11-20', createdAt: '2026-11-20T10:00:00Z' },
    { id: 's4', customerId: 'cB', productId: 'p1', qty: 5, date: '2026-12-01', createdAt: '2026-12-01T10:00:00Z' },
    { id: 's5', customerId: 'cX', productId: 'p4', qty: 7, date: '2026-12-01', createdAt: '2026-12-01T10:00:00Z' },
  ],
  erp_sellout: [
    { id: 'so1', seq: 1, date: '2026-05-01', promoter: 'P', cc: 'T01', code: 'M1', qty: 2, type: 'add' },
    { id: 'so2', seq: 2, date: '2026-11-28', promoter: 'P', cc: 'T01', code: 'M2', qty: 1, type: 'add' },
    { id: 'so3', seq: 3, date: '2026-10-01', promoter: 'P', cc: 'T02', code: 'M1', qty: 1, type: 'add' },
    { id: 'so4', seq: 4, date: '2026-04-01', promoter: 'P', cc: 'X99', code: 'M4', qty: 1, type: 'add' },
  ],
  erp_settings: { tradeDealers: ['T01', 'T02'] },
};

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1300 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/index.html'); await sleep(600);
  await p.evaluate((s) => { localStorage.clear(); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }, seed);
  await p.goto(BASE + '/slow-models.html'); await sleep(1600);

  const read = () => p.evaluate(() => {
    const dealers = [];
    let cur = null;
    [...document.querySelectorAll('#sm_dealers tbody tr')].forEach((tr) => {
      if (tr.classList.contains('dh')) { cur = { head: tr.innerText.replace(/\s+/g, ' ').trim(), items: [] }; dealers.push(cur); return; }
      const td = [...tr.children].map((x) => x.innerText.replace(/\s+/g, ' ').trim());
      if (cur) cur.items.push({ code: td[0], family: td[1], qty: td[2], value: td[3], lastSale: td[4], since: td[5], count: td[6] });
    });
    const nosale = [...document.querySelectorAll('#sm_nosale tbody tr')].map((tr) => [...tr.children].map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
    const models = [...document.querySelectorAll('#sm_models tbody tr')].map((tr) => { const td = [...tr.children].map((x) => x.innerText.replace(/\s+/g, ' ').trim()); return { code: td[0], dealers: td[2], qty: td[3], value: td[4], lastSale: td[5], since: td[6], oldest: td[7] }; });
    [...document.querySelectorAll('#sm_models_nosale tbody tr')].forEach((tr) => { const td = [...tr.children].map((x) => x.innerText.replace(/\s+/g, ' ').trim()); models.push({ code: td[0], dealers: td[2], qty: td[3], value: td[4], lastSale: 'مفيش بيع مسجل', since: '', oldest: td[5], noSale: true }); });
    return {
      kpis: document.getElementById('sm_kpis').innerText.replace(/\s+/g, ' ').trim(),
      missing: document.getElementById('sm_missing').innerText.replace(/\s+/g, ' ').trim(),
      dealers, models, nosale,
      days: document.getElementById('sm_days').value,
      trade: document.getElementById('sm_trade').checked,
      dh: document.getElementById('sm_dealers').innerText.replace(/\s+/g, ' ').trim(),
    };
  });

  let R = await read();
  say('KPIS', R.kpis);
  say('DEALERS', R.dealers);
  say('MODELS', R.models);
  ok(R.days === '90' && R.trade === true, 'الافتراضي: 90 يوم والتجارة بس', { days: R.days, trade: R.trade });
  const K = (t) => t.replace(/\s+/g, ' ');
  ok(/تجار عندهم أصناف بطيئة 1 /.test(K(R.kpis)), 'تاجر واحد عنده بطيء', R.kpis);
  ok(/أصناف بطيئة 1 /.test(K(R.kpis)), 'صنف بطيء واحد (M1) لأن M3 بقى في قسم من غير بيع مسجل', R.kpis);
  ok(/قطع واقفة 10 /.test(K(R.kpis)), '10 قطع واقفة في الإجمالي', R.kpis);
  ok(/القيمة بسعر اللست 10,000 /.test(K(R.kpis)), 'القيمة 10,000 بسعر اللست', R.kpis);
  ok(/من غير بيع مسجل 2 قطعة /.test(K(R.kpis)), 'قسم من غير بيع مسجل: 2 قطعة', R.kpis);

  ok(R.dealers.length === 1 && R.dealers[0].head.includes('تاجر أ'), 'التاجر أ بس في القايمة (تاجر ب بيبيع)', R.dealers.map((d) => d.head));
  const items = R.dealers[0].items;
  ok(items.length === 1, 'عنده صنف بطيء واحد (M1)', items.map((i) => i.code));
  const m1 = items.find((i) => i.code.includes('M1')), m3 = items.find((i) => i.code.includes('M3'));
  ok(!!m1 && m1.qty === '10' && m1.value === '10,000', 'M1: 10 قطع بقيمة 10,000', m1);
  ok(!!m1 && m1.lastSale === '01/05/2026' && /219/.test(m1.since), 'M1: آخر بيع 01/05/2026 ومن غير بيع 219 يوم', m1);
  ok(!!m1 && /01\/11\/2026/.test(m1.count) && /عدّ قديم/.test(m1.count), 'M1: العدّ 01/11/2026 ومعلّم قديم', m1 && m1.count);
  const ns = R.nosale || [];
  ok(ns.length === 1 && /M3/.test(ns[0].join(' ')), 'M3: في قسم «من غير بيع مسجل» تحت', ns);
  ok(ns.length === 1 && /20\/11\/2026/.test(ns[0].join(' ')) && !/قديم/.test(ns[0].join(' ')), 'M3: العدّ 20/11/2026 مش قديم', ns[0]);
  ok(!items.some((i) => i.code.includes('M2')), 'M2 (اتبيع قبل 8 أيام) مش في البطيء');
  ok(!R.dealers.some((d) => d.head.includes('بره التجارة')), 'برّه التجارة مخفي مع «التجارة بس»');

  ok(R.models.length === 2, 'لكل صنف: صنفين', R.models.map((m) => m.code));
  const mm1 = R.models.find((m) => m.code.includes('M1')), mm3 = R.models.find((m) => m.code.includes('M3'));
  ok(!!mm3 && /مفيش بيع مسجل/.test(mm3.lastSale), 'M3 في عرض الصنف: مفيش بيع في أي مكان', mm3);
  ok(!!mm1 && mm1.lastSale === '01/10/2026' && /66/.test(mm1.since), 'M1: آخر بيع في أي مكان 01/10/2026 (66 يوم) رغم إن تاجر أ بقاله 219', mm1);
  ok(!!mm1 && mm1.dealers === '1' && mm1.qty === '10', 'M1: تاجر واحد شايله بـ 10 قطع', mm1);
  ok(!!mm1 && /بيتباع عند حد تاني/.test(mm1.since), 'M1: معلّم إنه لسه بيتباع عند حد تاني (مش مرشح برومو)', mm1 && mm1.since);
  ok(!mm3 || !/بيتباع عند حد تاني/.test(mm3.since), 'M3: مفيش العلامة (مش بيتباع خالص)', mm3 && mm3.since);

  await p.screenshot({ path: SHOT });

  // ---- المدة 60 يوم: تاجر ب (66 يوم) يدخل ----
  await p.evaluate(() => { const el = document.getElementById('sm_days'); el.value = '60'; el.dispatchEvent(new Event('change')); });
  await sleep(500);
  R = await read();
  ok(R.dealers.length === 2, 'مدة 60: تاجر ب دخل (آخر بيع 66 يوم)', R.dealers.map((d) => d.head));
  ok(/قطع واقفة 15 /.test(K(R.kpis)), 'مدة 60: 15 قطعة', R.kpis);

  // ---- المدة 300 يوم ----
  await p.evaluate(() => { const el = document.getElementById('sm_days'); el.value = '300'; el.dispatchEvent(new Event('change')); });
  await sleep(500);
  R = await read();
  ok(R.dealers.length === 0, 'مدة 300: آخر بيع M1 (219 يوم) بقى جوّه المدة فمفيش صنف بطيء', R.dealers.map((d) => d.head));
  ok(/مفيش صنف بطيء في المدة دي/.test(R.dh), 'مدة 300: بيقول مفيش صنف بطيء مش شاشة فاضية', R.dh.slice(0, 120));

  // ---- الحفظ ----
  await p.reload(); await sleep(1500);
  R = await read();
  ok(R.days === '300', 'المدة اتحفظت بعد الريلود', R.days);

  // ---- التجارة بس off (على مدة 90) ----
  await p.evaluate(() => { const el = document.getElementById('sm_days'); el.value = '90'; el.dispatchEvent(new Event('change')); });
  await sleep(400);
  await p.evaluate(() => { const el = document.getElementById('sm_trade'); el.click(); });
  await sleep(500);
  R = await read();
  ok(R.dealers.some((d) => d.head.includes('بره التجارة')), 'شيل «التجارة بس» بيوّر التاجر اللي برّه', R.dealers.map((d) => d.head));

  // ---- رجّع 90 ----
  await p.click('#sm_reset'); await sleep(500);
  R = await read();
  ok(R.days === '90', 'زر الرجوع رجّع 90 يوم', R.days);

  // ---- صنف من غير سعر ----
  await p.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('erp_products'));
    st.push({ id: 'p5', sku: 'M5', name: 'M5 — من غير سعر', basePrice: 0, category: 'أجهزة|سخان' });
    localStorage.setItem('erp_products', JSON.stringify(st));
    const ds = JSON.parse(localStorage.getItem('erp_dealer_stock'));
    ds.push({ id: 's6', customerId: 'cA', productId: 'p5', qty: 3, date: '2026-12-02', createdAt: '2026-12-02T10:00:00Z' });
    localStorage.setItem('erp_dealer_stock', JSON.stringify(ds));
  });
  await p.reload(); await sleep(1500);
  R = await read();
  const m5row = (R.nosale || []).find((r) => r.join(' ').includes('M5'));
  const m5 = m5row ? { value: m5row[4] } : null;
  ok(!!m5 && /من غير سعر/.test(m5.value), 'صنف من غير سعر: مكتوب «من غير سعر» مش صفر مطمن', m5);
  ok(/من غير سعر مسجل/.test(R.missing), 'بيقول في الناقص إن فيه صنف من غير سعر', R.missing);

  await p.screenshot({ path: SHOT.replace('.png', '-full.png') });

  // ---- سعر القايمة يكسب سعر الصنف -------
  await p.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('erp_settings') || '{}');
    st.erp_price_history = { models: { M1: [{ d: '2026-06-01', p: 900 }, { d: '2026-12-01', p: 1200 }] } };
    localStorage.setItem('erp_settings', JSON.stringify(st));
  });
  await p.reload(); await sleep(1500);
  R = await read();
  const m1p = R.dealers[0].items.find((i) => i.code.includes('M1'));
  ok(!!m1p && m1p.value === '12,000', 'سعر قايمة الأسعار (1,200) هو اللي بيتحسب مش سعر الصنف (1,000)', m1p);

  // ---- داتا فاضية ----
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await sleep(1400);
  R = await read();
  say('EMPTY_MISSING', R.missing);
  say('EMPTY_DEALERS', R.dh);
  ok(/مفيش عدّ مخزون مسجل/.test(R.missing), 'داتا فاضية: بيقول مفيش عدّ مخزون');
  ok(/مفيش عمليات سيل أوت/.test(R.missing), 'داتا فاضية: بيقول مفيش سيل أوت');
  ok(/مفيش صنف بطيء في المدة دي/.test(R.dh), 'داتا فاضية: الجدول بيقول مفيش صنف بطيء (مش شاشة فاضية)', R.dh);
  await p.screenshot({ path: SHOT.replace('.png', '-empty.png') });

  await b.close();
  console.log(fails ? `\nFAILURES: ${fails}` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
