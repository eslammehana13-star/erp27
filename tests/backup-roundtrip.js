// استعادة نسخة حقيقية من نسخة main: نعمل النسخة من الـbuild اللي على main، نستعيدها في الفرع،
// ونتأكد إن كل المفاتيح رجعت زي ما هي والأرقام المعروضة على الصفحات زي ما هي بالحرف.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const fs = require('fs');
const MAIN = process.env.MAIN || 'http://127.0.0.1:8802';
const BRANCH = process.env.BASE || 'http://127.0.0.1:8801';
const DL = '/tmp/bk-dl';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const SEED = `(async () => {
  const now = new Date().toISOString();
  localStorage.clear();
  const m = await import('./erp-data-layer.js');
  m.initStorage();
  const prods = [
    ['C1', 'بوتاجاز 60', 'MDA | بوتاجازات'], ['C2', 'بوتاجاز 90', 'MDA | بوتاجازات'], ['F1', 'ثلاجة 16 قدم', 'MDA | ثلاجات'],
  ].map(([sku, name, category], i) => ({ id: 'p' + i, createdAt: now, name, sku, unit: 'قطعة', reorderLevel: 5, basePrice: 1140, offerPrice: null, category, description: '' }));
  const custs = [
    ['D1', 'تاجر واحد', 10000], ['D2', 'تاجر اتنين', 0], ['D3', 'تاجر تلاتة', 0],
  ].map(([code, name, opening], i) => ({ id: 'c' + i, createdAt: now, name, code, category: 'تجارة', openingBalance: opening, creditLimit: 50000, phone: '0100000000' + i, discountRate: i === 1 ? 3 : 0, openingBalanceDate: '2026-01-01', payType: 'credit', checkDays: 60, changeLog: [] }));
  const bySku = new Map(prods.map((x) => [x.sku, x.id]));
  const byCode = new Map(custs.map((c) => [c.code, c.id]));
  const mk = (id, code, sku, qty, price, date, status) => ({
    id, createdAt: now, customerId: byCode.get(code), repId: null,
    items: [{ productId: bySku.get(sku), qty, unitPrice: price, status, deliveredAt: status === 'delivered' ? date : null, listPriceAtSale: price }],
    subtotal: qty * price, cashDiscount: false, discountRate: 0, discountAmount: 0, total: qty * price,
    date, invoiceNo: '#' + id.slice(1), orderNumber: null, sentByEmail: false, archived: false, status, deliveredAt: status === 'delivered' ? date : null,
  });
  const orders = [
    mk('o0', 'D1', 'C1', 10, 1140, '2026-02-10', 'delivered'),
    mk('o1', 'D2', 'C2', 4, 1140, '2026-11-05', 'delivered'),
    mk('o2', 'D3', 'F1', 5, 2280, '2026-03-01', 'delivered'),
    mk('o3', 'D1', 'F1', 3, 2280, '2026-12-02', 'confirmed'),
  ];
  const returns = [{ id: 'r0', createdAt: now, orderId: 'o0', customerId: byCode.get('D1'), items: [{ productId: bySku.get('C1'), qty: 2, unitPrice: 1140 }], totalValue: 2280, date: '2026-04-01' }];
  const checks = [{ id: 'k0', customerId: byCode.get('D1'), amount: 3000, dueDate: '2026-12-20', status: 'pending', receivedAt: '2026-11-20' }];
  const receipts = [{ id: 'd0', customerId: byCode.get('D1'), amount: 2000, method: 'bank_transfer', date: '2026-11-25' }];
  localStorage.setItem('erp_products', JSON.stringify(prods));
  localStorage.setItem('erp_customers', JSON.stringify(custs));
  localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
  localStorage.setItem('erp_sales_returns', JSON.stringify(returns));
  localStorage.setItem('erp_checks', JSON.stringify(checks));
  localStorage.setItem('erp_receipts', JSON.stringify(receipts));
  localStorage.setItem('erp_dealer_stock', JSON.stringify([{ customerId: byCode.get('D1'), productId: bySku.get('C1'), qty: 4, date: '2026-11-30' }]));
  m.setTradeDealers(['D1', 'D2', 'D3']);
  m.setSetting('erp_price_list', { listDate: '2026-12-01', models: [{ code: 'C1', price: 12999 }] });
  return true;
})()`;

// الأرقام اللي بنقارنها: أرقام محددة معروفة على الصفحات، مش كل رقم في الصفحة
const numsIn = (txt) => (txt.match(/-?\d[\d,\u066C]*(?:\.\d+)?/g) || [])
  .map((x) => Number(String(x).replace(/[,\u066C]/g, '')))
  .filter((n) => Number.isFinite(n))
  .map((n) => String(Math.round(n * 100) / 100));

const METRICS = async (p, base) => {
  const out = {};
  await p.goto(base + '/customers.html', { waitUntil: 'networkidle2' });
  await sleep(600);
  out.customerD1 = await p.evaluate(() => {
    const row = [...document.querySelectorAll('tr')].find((r) => /D1/.test(r.textContent || ''));
    return row ? row.innerText : '';
  });
  await p.goto(base + '/manager.html', { waitUntil: 'networkidle2' });
  await sleep(700);
  out.managerSales = await p.evaluate(() => {
    const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && /إجمالي المبيعات/.test(e.textContent || ''));
    const box = el ? el.closest('.kpi') || el.parentElement : null;
    return box ? box.innerText : '';
  });
  await p.goto(base + '/reports.html', { waitUntil: 'networkidle2' });
  await sleep(700);
  out.reportsTotal = await p.evaluate(() => {
    const row = [...document.querySelectorAll('tr')].find((r) => /الإجمالي/.test(r.textContent || ''));
    return row ? row.innerText : '';
  });
  Object.keys(out).forEach((k) => { out[k] = numsIn(out[k]); });
  return out;
};

(async () => {
  fs.rmSync(DL, { recursive: true, force: true });
  fs.mkdirSync(DL, { recursive: true });
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.setViewport({ width: 1440, height: 1100 });
  const client = await p.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: DL });
  p.on('dialog', (d) => d.accept());

  // 1) نسخة main: نحمّل البيانات ونعمل النسخة الاحتياطية من صفحة backup
  await p.goto(MAIN + '/backup.html', { waitUntil: 'networkidle2' });
  await p.evaluate(SEED);
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(500);
  await p.click('#btnDownload');
  let file = null;
  for (let i = 0; i < 40; i++) {
    // الاسم الحالي: erp-backup-YYYY-MM-DD.json (مفيش «preupdate» في أي اسم بيتولّد دلوقتي)
    const f = fs.readdirSync(DL).filter((x) => /^erp-backup(-\d{4}-\d{2}-\d{2})?\.json$/.test(x));
    if (f.length) { file = DL + '/' + f[0]; break; }
    await sleep(250);
  }
  ok(!!file, 'النسخة الاحتياطية اتنزلت من نسخة main' + (file ? ' (' + require('path').basename(file) + ')' : ''));
  if (!file) { await b.close(); process.exit(1); }
  const raw = fs.readFileSync(file, 'utf8');
  const parsed = JSON.parse(raw);
  // ملف النسخة على main شكله { takenAt, stamp, data: { erp_* } }
  const payload = parsed && parsed.data ? parsed.data : parsed;
  ok(Object.keys(payload).length >= 15, 'الملف فيه ' + Object.keys(payload).length + ' مفتاح erp_*');
  const mainState = payload; // محتوى ملف النسخة نفسه

  // أرقام نسخة main قبل أي حاجة
  const mainNums = await METRICS(p, MAIN);

  // 2) الفرع: نمسح البيانات ونستعيد الملف نفسه من خلال صفحة الاستعادة
  await p.goto(BRANCH + '/backup.html', { waitUntil: 'networkidle2' });
  await p.evaluate(() => localStorage.clear());
  await p.reload({ waitUntil: 'networkidle2' });
  await sleep(400);
  const input = await p.$('#file');
  await input.uploadFile(file);
  // صفحة الاستعادة بتنزّل نسخة أمان الأول، بعدين تستعيد وتعمل reload
  await sleep(1500);
  try { await p.waitForNavigation({ timeout: 8000 }); } catch (e) {}
  await sleep(1200);

  const back = await p.evaluate(() => {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('erp_')) out[k] = localStorage.getItem(k); }
    return out;
  });

  // مفاتيح البرنامج الحالية بس (الملف ممكن يكون فيه جدول اتشال من البرنامج)
  const known = await p.evaluate(async () => {
    const m = await import('./erp-data-layer.js');
    const dump = m.exportAllData();
    return Object.keys(dump).filter((k) => k.startsWith('erp_'));
  });
  ok(known.filter((k) => !(k in back)).length === 0, 'كل جداول البرنامج الحالية اترجعت (' + Object.keys(back).length + ' مفتاح)');

  const strip = (v) => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') {
      const o = {};
      Object.keys(v).forEach((k) => { if (k !== 'deliveryMigrated') o[k] = strip(v[k]); }); // علامة بيرميها الترحيل بعد الاستعادة
      return o;
    }
    return v;
  };
  const norm = (v) => {
    if (v === undefined || v === null) return v;
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch (e) { return v; }
  };
  // مفتاح مش موجود = نفس القيمة الفاضية ([] أو {}) لأن الاستعادة بتسيب الفاضي مش بتكتبه
  const same = (k) => {
    const mv = strip(norm(mainState[k]));
    const bv = k in back ? strip(norm(back[k])) : undefined;
    if (JSON.stringify(mv) === JSON.stringify(bv)) return true;
    const empty = (x) => x === undefined || (Array.isArray(x) && x.length === 0) || (x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 0);
    if (empty(mv) && empty(bv)) return true;
    return false;
  };
  const diffs = Object.keys(mainState).filter((k) => known.includes(k)).filter((k) => !same(k));
  ok(diffs.length === 0, 'كل مفتاح رجع بنفس القيمة بالحرف' + (diffs.length ? ' → مختلف: ' + diffs.join(', ') : ''));

  // 3) نفس الأرقام على الصفحات في النسختين
  const brNums = await METRICS(p, BRANCH);
  for (const k of Object.keys(mainNums)) {
    const a = JSON.stringify(mainNums[k]);
    const c = JSON.stringify(brNums[k]);
    ok(a === c, 'أرقام ' + k + ' زي بعضها (' + mainNums[k].length + ' رقم)');
    if (a !== c) {
      const A = mainNums[k], C = brNums[k];
      for (let i = 0; i < Math.max(A.length, C.length); i++) if (A[i] !== C[i]) { console.log('     main:', JSON.stringify(A[i] || null).slice(0, 200), '\n     br  :', JSON.stringify(C[i] || null).slice(0, 200)); break; }
    }
  }

  await b.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(1); });
