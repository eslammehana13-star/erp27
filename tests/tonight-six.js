// الست إصلاحات: معاينة الحدود قبل الحفظ، التنحّي لحد ما الرقم يتغيّر، أساس الرصيد، نطاق التجارة،
// الشيك من غير تاريخ، وقسم «من غير بيع مسجل» + الجرد القديم برّه الإجمالي + أكواد السيل أوت الغريبة.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOT = process.env.SHOT || '/tmp/t/tonight.png';
let fails = 0;
const ok = (c, label, extra) => { if (!c) fails++; console.log((c ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };
const plus = (d) => { const x = new Date(Date.UTC(2026, 11, 6)); x.setUTCDate(x.getUTCDate() + d); return x.toISOString().slice(0, 10); };

const seed = {
  erp_customers: [
    { id: 'cA', name: 'تاجر قريب', code: 't01', creditLimit: 100000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cB', name: 'تاجر متعدي', code: 'T02', creditLimit: 50000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cX', name: 'بره التجارة', code: 'X99', creditLimit: 100000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
  ],
  erp_sales_orders: [
    { id: 'oA', customerId: 'cA', total: 95000, date: '2026-08-01', items: [{ productId: 'p1', qty: 5, unitPrice: 19000, status: 'delivered', deliveredAt: '2026-08-01' }] },
    { id: 'oB', customerId: 'cB', total: 60000, date: '2026-11-25', items: [{ productId: 'p1', qty: 5, unitPrice: 12000, status: 'delivered', deliveredAt: '2026-11-25' }] },
    { id: 'oX', customerId: 'cX', total: 95000, date: '2026-08-10', items: [{ productId: 'p1', qty: 5, unitPrice: 19000, status: 'delivered', deliveredAt: '2026-08-10' }] },
  ],
  erp_checks: [
    { id: 'k1', customerId: 'cA', amount: 25000, checkNumber: '111', dueDate: plus(3), status: 'holding' },
    { id: 'k2', customerId: 'cB', amount: 12000, checkNumber: '222', dueDate: plus(-5), status: 'delivered_office' },
    { id: 'k9', customerId: 'cA', amount: 4000, checkNumber: '999', status: 'holding' },
  ],
  erp_products: [
    { id: 'p1', sku: 'M1', name: 'M1 — موديل واحد', basePrice: 1000, category: 'أجهزة|بوتاجاز' },
    { id: 'p3', sku: 'M3', name: 'M3 — موديل تلاتة', basePrice: 2000, category: 'أجهزة|سخان' },
    { id: 'p6', sku: 'M6', name: 'M6 — موديل ستة', basePrice: 500, category: 'أجهزة|سخان' },
  ],
  erp_dealer_stock: [
    { id: 's1', customerId: 'cA', productId: 'p1', qty: 10, date: '2026-11-01', createdAt: '2026-11-01T10:00:00Z' },
    { id: 's3', customerId: 'cA', productId: 'p3', qty: 2, date: '2026-11-20', createdAt: '2026-11-20T10:00:00Z' },
    { id: 's6', customerId: 'cA', productId: 'p6', qty: 4, date: '2026-05-01', createdAt: '2026-05-01T10:00:00Z' },
    { id: 's4', customerId: 'cB', productId: 'p1', qty: 5, date: '2026-12-01', createdAt: '2026-12-01T10:00:00Z' },
  ],
  erp_sellout: [
    { id: 'so1', seq: 1, date: '2026-05-01', promoter: 'P', cc: 'T01', code: 'M1', qty: 2, type: 'add' },
    { id: 'so2', seq: 2, date: '2026-10-01', promoter: 'P', cc: 'T02', code: 'M1', qty: 1, type: 'add' },
    { id: 'so3', seq: 3, date: '2026-02-01', promoter: 'P', cc: 'T01', code: 'M6', qty: 1, type: 'add' },
    { id: 'so4', seq: 4, date: '2026-11-01', promoter: 'P', cc: 'T01', code: 'ZZZ9', qty: 1, type: 'add' },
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
  await p.reload(); await sleep(1600);

  const readAlerts = () => p.evaluate(() => {
    const secs = [...document.querySelectorAll('#al_body > div')];
    const sec = (label) => { const d = secs.find((x) => x.textContent.includes(label)); return d ? { head: d.querySelector('div').innerText.replace(/\s+/g, ' ').trim(), items: [...d.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim()) } : null; };
    return {
      summary: document.getElementById('al_summary').innerText.replace(/\s+/g, ' ').trim(),
      preview: document.getElementById('al_preview').innerText.replace(/\s+/g, ' ').trim(),
      saveDisabled: document.getElementById('al_save').disabled,
      credit: sec('حد الائتمان'), overdue: sec('فات استحقاقها'), soon: sec('مستحقة قريب'), stopped: sec('وقفوا الشراء'),
      ratio: document.getElementById('al_ratio').value,
    };
  });

  let R = await readAlerts();
  console.log('SUMMARY:', R.summary);
  console.log('CREDIT:', JSON.stringify(R.credit));
  // الجملة القديمة (شامل أوردرات لسه ما اتأكدتش) كانت غلط واتصححت: الرصيد بيسجّل المسلَّم بس
  ok(/الرصيد بيسجّل اللي اتسلّم بس/.test(R.credit.items.join(' ')), 'سطر الحد الائتماني بيقول إن الرصيد مسلَّم بس', R.credit.items[0]);
  ok(/قربوا من حد الائتمان \(2\)/.test(R.credit.head), 'تاجرين في الحد الائتماني', R.credit.head);
  ok(!R.credit.items.some((t) => t.includes('بره التجارة')), 'برّه التجارة مخفي (كود T01 اتطابق رغم إنه t01 صغير)', R.credit.items);
  ok(/1 شيك مفتوح من غير تاريخ استحقاق/.test(R.summary) && /999/.test(R.summary), 'شيك من غير تاريخ استحقاق بيتقال ومعه رقمه', R.summary);
  ok(R.saveDisabled === true && R.preview === '', 'قبل أي تعديل: زرار الحفظ مقفول ومفيش معاينة');

  // ---- معاينة قبل الحفظ ----
  await p.evaluate(() => { const el = document.getElementById('al_ratio'); el.value = '98'; el.dispatchEvent(new Event('input')); });
  await sleep(400);
  R = await readAlerts();
  console.log('PREVIEW:', R.preview);
  ok(/بالحدود دي: 4 تنبيه/.test(R.preview) && /-1 عن المحفوظ/.test(R.preview), 'المعاينة بتقول 4 تنبيه (-1) بالحد 98%', R.preview);
  ok(R.saveDisabled === false, 'زرار الحفظ اتفعّل');
  ok(R.ratio === '98' && (await p.evaluate(() => JSON.parse(localStorage.getItem('erp_settings') || '{}').alertSettings)) === undefined, 'لسه ما اتحفظش في التخزين');

  await p.click('#al_save'); await sleep(600);
  R = await readAlerts();
  ok(R.credit.items.length === 1 && R.credit.items[0].includes('تاجر متعدي'), 'بعد الحفظ: المتعدّي بس فضل', R.credit.items);
  ok((await p.evaluate(() => JSON.parse(localStorage.getItem('erp_settings')).alertSettings.creditRatio)) === 98, 'الحد اتحفظ 98');

  // ---- التنحّي لحد ما الرقم يتغيّر ----
  await p.evaluate(() => { const el = document.getElementById('al_ratio'); el.value = '85'; el.dispatchEvent(new Event('input')); });
  await sleep(300);
  await p.click('#al_save'); await sleep(500);
  R = await readAlerts();
  ok(R.credit.items.length === 2, 'رجع 2 تنبيه بعد ما الحد رجع 85', R.credit.items.length);
  await p.evaluate(() => { const btn = document.querySelector('#al_body [data-dismiss]'); btn.click(); });
  await sleep(500);
  R = await readAlerts();
  console.log('AFTER DISMISS:', R.summary);
  ok(R.credit.items.length === 1, 'التنبيه المتنحّى خرج من القايمة', R.credit.items.length);
  ok(/1 متنحّى/.test(R.summary), 'العدّاد بيقول 1 متنحّى', R.summary);
  // غيّر الرقم اللي وراه (الرصيد) → لازم يرجع
  await p.evaluate(() => {
    const o = JSON.parse(localStorage.getItem('erp_sales_orders'));
    o.push({ id: 'oB2', customerId: 'cB', total: 1000, date: '2026-11-26', items: [{ productId: 'p1', qty: 1, unitPrice: 1000, status: 'delivered', deliveredAt: '2026-11-26' }] });
    localStorage.setItem('erp_sales_orders', JSON.stringify(o));
  });
  await p.reload(); await sleep(1500);
  R = await readAlerts();
  ok(R.credit.items.length === 2 && /61,000/.test(R.credit.items.join(' ')), 'لما الرقم اللي ورا التنبيه المتنحّى اتغيّر (61,000) رجع', R.credit.items);
  await p.screenshot({ path: SHOT });

  // ---- الأصناف البطيئة ----
  await p.goto(BASE + '/slow-models.html'); await sleep(1600);
  const S = await p.evaluate(() => {
    const rows = (sel) => [...document.querySelectorAll(sel + ' tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()));
    return {
      kpis: document.getElementById('sm_kpis').innerText.replace(/\s+/g, ' ').trim(),
      basis: document.getElementById('sm_basis').innerText.replace(/\s+/g, ' ').trim(),
      missing: document.getElementById('sm_missing').innerText.replace(/\s+/g, ' ').trim(),
      dealers: document.getElementById('sm_dealers').innerText.replace(/\s+/g, ' ').trim(),
      nosale: rows('#sm_nosale'),
      nosaleHead: document.getElementById('sm_nsh').innerText.replace(/\s+/g, ' ').trim(),
    };
  });
  console.log('SLOW KPIS:', S.kpis);
  console.log('NOSALE:', JSON.stringify(S.nosale));
  ok(/قيمة بضاعة واقفة بأسعار اللست الحالية شامل الضريبة — مش ربح ولا تكلفة شراء/.test(S.basis), 'السطر الثابت تحت الإجمالي موجود بنصه', S.basis);
  ok(/قطع واقفة 10 /.test(S.kpis.replace(/\s+/g, ' ')), 'القطع في الإجمالي 10 (من غير الجرد القديم)', S.kpis);
  ok(/القيمة بسعر اللست 10,000 /.test(S.kpis.replace(/\s+/g, ' ')), 'القيمة في الإجمالي 10,000 (من غير الجرد القديم)', S.kpis);
  ok(/على جرد قديم 4 قطعة/.test(S.kpis.replace(/\s+/g, ' ')), 'الجرد القديم لوحده: 4 قطعة', S.kpis);
  ok(/2,000/.test(S.kpis), 'قيمة الجرد القديم 2,000 لوحدها', S.kpis);
  ok(/1 عملية سيل أوت بكود صنف مش في الكتالوج/.test(S.missing), 'عمليات السيل أوت بكود مش في الكتالوج متعدّدة ومعلنة', S.missing);
  ok(S.nosale.length === 1 && /M3/.test(S.nosale[0].join(' ')) && /تاجر قريب/.test(S.nosale[0].join(' ')), 'M3 (من غير بيع مسجل) في القسم التحتاني مش على القمة', S.nosale);
  ok(!/M3/.test(S.dealers), 'M3 مش في جدول التاجر الرئيسي', S.dealers);
  ok(/أقدم من المدة/.test(S.dealers), 'سطر الجرد القديم معلّم إنه أقدم من المدة', S.dealers.slice(0, 400));
  ok(/1 سطر/.test(S.nosaleHead), 'عنوان قسم «من غير بيع مسجل» فيه عدد السطور', S.nosaleHead);

  await p.screenshot({ path: SHOT.replace('.png', '-slow.png') });
  await b.close();
  console.log(fails ? `\nFAILURES: ${fails}` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
