// مدى العقد بالأيام + إشعار مرة واحدة يشرح اللي اتغيّر (كله جوّه المتصفح).
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const SHOT = process.env.SHOT || '';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const seed = async (p) => p.evaluate(async () => {
  localStorage.clear();
  localStorage.setItem('erp_customers', JSON.stringify([
    { id: 'c4', name: 'تاجر رابع', code: 'T04', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'c3', name: 'تاجر تالت', code: 'T03', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
  ]));
  localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'BGS-100', name: 'بوتاجاز', basePrice: 100, category: 'بوتاجازات' }]));
  localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T04', 'T03'] }));
  const m = await import('/erp-data-layer.js?v=rz2');
  const mk = (date, qty) => { const o = m.recordSale({ customerId: 'c4', items: [{ productId: 'p1', qty, unitPrice: 100 }], date }); m.updateOrderItemStatus(o.id, 0, 'delivered', date); };
  mk('2026-03-05', 10); // برّه مدة العقد
  mk('2026-03-18', 3);  // جوّه المدة
  localStorage.setItem('erp_dealer_contracts', JSON.stringify({
    c4: { from: '2026-03-15', to: '2026-03-20', cookers: 10 },
    c3: { from: '2026-01-01', to: '2026-12-31', cookers: 0 },
  }));
});

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1000 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await seed(p);

  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(1000);
  const cell = await p.evaluate(() => { const tr = document.querySelector('tr[data-cid="c4"]'); return tr ? tr.querySelector('td.contract b').textContent.trim() : null; });
  ok(cell !== null && /^3\b/.test(cell), 'المسلَّم في عقد 15–20 مارس = 3 (18 مارس) مش 13', { cell });

  const notice = await p.evaluate(() => {
    const card = document.getElementById('ckRangeCard');
    if (!card) return null;
    const tr = card.querySelector('tbody tr');
    return { rows: card.querySelectorAll('tbody tr').length, cells: tr ? [...tr.children].map((c) => c.textContent.trim()) : [], text: card.textContent.slice(0, 200) };
  });
  ok(notice && notice.rows === 1, 'إشعار واحد بس بيظهر ويذكر العقد اللي اتغيّر لوحده', notice);
  const joined = notice ? notice.cells.join(' | ') : '';
  ok(notice && joined.includes('T04') && /13 \(130%\)/.test(joined) && /3 \(30%\)/.test(joined),
    'والإشعار بيقول قبل 13 (130%) وبعد 3 (30%)', notice);

  if (SHOT) { const card = await p.$('#ckRangeCard'); await card.screenshot({ path: SHOT }); }

  // قفل الإشعار → مايرجعش تاني بعد الريلود
  await p.click('#ckRangeDismiss'); await sleep(300);
  const gone = await p.evaluate(() => !document.getElementById('ckRangeCard'));
  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(900);
  const goneAfterReload = await p.evaluate(() => !document.getElementById('ckRangeCard'));
  ok(gone && goneAfterReload, 'بعد ما يتقفل مابيرجعش تاني (ولا بعد الريلود)', { gone, goneAfterReload });

  // مفيش تغيير → مفيش إشعار خالص
  await seed(p);
  await p.evaluate(() => {
    localStorage.setItem('erp_dealer_contracts', JSON.stringify({ c4: { from: '2026-03-01', to: '2026-03-31', cookers: 10 } }));
  });
  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  const none = await p.evaluate(() => ({ card: !!document.getElementById('ckRangeCard'), cell: document.querySelector('tr[data-cid="c4"] td.contract b').textContent.trim() }));
  ok(!none.card && /^13\b/.test(none.cell), 'عقد بيغطي الشهر كله: نفس الرقم القديم ومفيش إشعار', none);

  // حفظ العقود من الشاشة نفسها، وبعدين تحميل جديد: الإشعار لازم يظهر على تحميل جديد مش على تعديل في نفس الجلسة
  await seed(p);
  await p.goto(BASE + '/contracts.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  await p.evaluate(() => {
    const set = (cid, key, val) => {
      const inp = document.querySelector(`tr[data-cid="${cid}"] input[data-k="${key}"]`);
      if (!inp) return;
      inp.value = val;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
    };
    set('c4', 'cookers', '10'); set('c4', 'from', '2026-03-15'); set('c4', 'to', '2026-03-20');
    set('c3', 'from', '2026-01-01'); set('c3', 'to', '2026-12-31');
    document.getElementById('ckSaveAll').click();
  });
  await sleep(500);
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('erp_dealer_contracts') || '{}'));
  ok(saved && saved.c4 && saved.c4.from === '2026-03-15' && saved.c4.to === '2026-03-20', 'العقود اتحفظت من الشاشة', saved);

  await p.reload({ waitUntil: 'domcontentloaded' }); await sleep(1000);
  const fresh = await p.evaluate(() => {
    const card = document.getElementById('ckRangeCard');
    const tr = card ? card.querySelector('tbody tr') : null;
    return card ? { rows: card.querySelectorAll('tbody tr').length, text: tr ? [...tr.children].map((c) => c.textContent.trim()).join(' | ') : '' } : null;
  });
  ok(fresh && fresh.rows === 1 && /13 \(130%\)/.test(fresh.text) && /3 \(30%\)/.test(fresh.text), 'بعد تحميل جديد (عقود محفوظة) الإشعار بيظهر بنفس الأرقام', fresh);
  const shot2 = process.env.SHOT_FRESH || '';
  if (shot2 && fresh) { const card = await p.$('#ckRangeCard'); await card.screenshot({ path: shot2 }); }

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  await b.close();
  console.log((fail ? 'FAILURES — ' : 'ALL PASS — ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
