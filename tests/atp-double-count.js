// تضاعف الكمية في المتاح الفعلي: أوردر اتعمل في البرنامج واتحجز على الساب قبل ملف ATP، وبعدين اتأكد في البرنامج
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

const FILE = '2026-12-09T08:00:00.000Z';   // ملف ATP اتنزل الصبح
const NOW = '2026-12-09T13:00:00.000Z';    // وقت التأكيد في البرنامج

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });

  const res = await p.evaluate(async (FILE, NOW) => {
    localStorage.clear();
    const mk = (id, sku) => ({ id, createdAt: '2026-01-01T00:00:00.000Z', name: 'صنف ' + sku, sku, unit: 'قطعة', basePrice: 15000, category: 'MDA | بوتاجازات', reorderLevel: 0, openingStock: 0 });
    const prods = [mk('p1', 'AAA1'), mk('p2', 'AAA2'), mk('p3', 'AAA3'), mk('p4', 'AAA4'), mk('p5', 'AAA5')];
    localStorage.setItem('erp_products', JSON.stringify(prods));
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', createdAt: '2026-01-01T00:00:00.000Z', name: 'تاجر', code: '8200100014', category: 'تجارة', openingBalance: 0, creditLimit: 0, phone: '', discountRate: 0, openingBalanceDate: null, payType: 'credit', checkDays: 0, changeLog: [] }]));
    // ملف ATP: atp 100 · orders 20 · remaining 80 لكل صنف
    localStorage.setItem('erp_stock_status_log', JSON.stringify(prods.map((x, i) => ({ id: 's' + i, createdAt: FILE, batch: FILE, productId: x.id, atp: 100, incoming: 0, orders: 20, remaining: 80, pxxGroup: '', note: '', date: FILE }))));
    localStorage.setItem('erp_settings', JSON.stringify({ atpLatestBatch: { id: FILE, date: FILE, count: 5 } }));
    const ord = (id, pid, extra) => ({
      id, createdAt: '2026-12-09T09:00:00.000Z', customerId: 'c1', repId: null,
      items: [{ productId: pid, qty: 10, unitPrice: 1140, status: 'confirmed' }],
      subtotal: 11400, cashDiscount: false, discountRate: 0, discountAmount: 0, total: 11400,
      date: '2026-12-09', invoiceNo: '#' + id, orderNumber: null, sentByEmail: false, archived: false,
      status: 'confirmed', confirmedAt: NOW, ...extra,
    });
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      // 1) اتحجز على الساب في يوم الملف قبل نزوله (7:30) واتأكد في البرنامج 13:00 ← الحالة اللي إسلام شافها: مفيش خصم تاني
      ord('o1', 'p1', { orderNumber: '20001111', orderNumberUpdatedAt: '2026-12-09T07:30:00.000Z' }),
      // 2) أوردر برنامج بس (مفيش رقم طلبية) واتأكد 13:00 ← المفروض يتخصم
      ord('o2', 'p2', {}),
      // 3) اتحجز على الساب بعد يوم الملف (10/12) ← المفروض يتخصم
      ord('o3', 'p3', { orderNumber: '20002222', orderNumberUpdatedAt: '2026-12-10T10:00:00.000Z', bookedAt: '2026-12-10T10:00:00.000Z' }),
      // 4) لسه Unconfirmed بس عليه رقم طلبية ← يظهر «لسه ما اتحجزش» ومش بيتخصم
      ord('o4', 'p4', { status: 'unconfirmed', confirmedAt: null, orderNumber: '20003333', orderNumberUpdatedAt: '2026-12-09T07:30:00.000Z' }),
      // 5) اتحجز على الساب قبل الملف بيوم (8/12) ← الملف حسبه خلاص
      ord('o5', 'p5', { orderNumber: '20004444', orderNumberUpdatedAt: '2026-12-08T15:00:00.000Z' }),
    ]));
    const m = await import('./erp-data-layer.js?cb=' + Date.now());
    const map = m.buildAtpMap();
    const out = {};
    ['p1', 'p2', 'p3', 'p4', 'p5'].forEach((pid) => {
      const a = map.get(pid) || {};
      out[pid] = { remaining: a.remaining, pending: a.pending, unbooked: a.unbooked, effective: a.effective };
    });
    return out;
  }, FILE, NOW);

  console.log('map:', JSON.stringify(res));
  ok(res.p1.effective === 80, 'أوردر محجوز على الساب قبل الملف: المتاح يفضل 80 (مش يتخصم تاني) — طلع ' + res.p1.effective);
  ok(res.p1.pending === 0, 'مفيش خصم مزدوج للأوردر المحجوز قبل الملف (pending=0)');
  ok(res.p2.effective === 70, 'أوردر برنامج بس اتأكد بعد الملف: يتخصم مرة (70)');
  ok(res.p3.effective === 70, 'أوردر اتحجز على الساب بعد يوم الملف: يتخصم (70)');
  ok(res.p4.effective === 80, 'أوردر لسه Unconfirmed: مش بيتخصم');
  ok(res.p4.unbooked === 10, 'أوردر Unconfirmed بيظهر في «لسه ما اتحجزش» بـ10');
  ok(res.p5.effective === 80, 'أوردر محجوز على الساب قبل الملف بيوم: الملف حسبه خلاص (80)');

  // نفس الحالة على شاشة المخزون نفسها: عمود «المتاح الفعلي» لازم يطلع 80 مش 70
  await p.goto(BASE + '/inventory.html', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 900));
  const uiRows = await p.evaluate(() => [...document.querySelectorAll('#itemsBody tr')].map((tr) => {
    const o = {};
    [...tr.querySelectorAll('td')].forEach((td) => { const l = td.getAttribute('data-label'); if (l) o[l] = td.textContent.trim(); });
    return o;
  }));
  const row1 = uiRows.find((r) => (r['الصنف'] || '').includes('AAA1'));
  console.log('inventory row AAA1:', JSON.stringify(row1));
  ok(!!row1 && row1['المتاح الفعلي'] === '80', 'شاشة المخزون بتعرض المتاح الفعلي 80 للأوردر المحجوز قبل الملف');

  console.log('ERRORS:', errs.length ? JSON.stringify(errs) : 'none');
  console.log('RESULT:', pass + ' passed, ' + fail + ' failed');
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
