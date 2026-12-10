// تنبيهات النهاردة: الحد الائتماني، الشيكات (فات/قريب)، وقفوا الشراء، الحدود اللي بيعدّلها، والتجارة بس.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', typeof v === 'string' ? v : JSON.stringify(v));
const BASE = process.env.BASE || 'http://localhost:8801';
const SHOT = process.env.SHOT || '/tmp/t/alerts.png';
let fails = 0;
const ok = (cond, label, extra) => { if (!cond) fails++; console.log((cond ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? ' :: ' + JSON.stringify(extra) : '')); };

const today = '2026-12-06';
const plus = (days) => { const d = new Date(); d.setDate(d.getDate() + days); return d.toISOString().slice(0, 10); }; // نسبي للنهاردة: التواريخ المثبّتة كانت بتفشل بعد يوم 06/12

const seed = {
  erp_customers: [
    { id: 'cA', name: 'تاجر قريب', code: 'T01', creditLimit: 100000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cB', name: 'تاجر متعدي', code: 'T02', creditLimit: 50000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cC', name: 'تاجر مرتاح', code: 'T03', creditLimit: 200000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cD', name: 'تاجر كاش', code: 'T04', creditLimit: 70000, payType: 'cash', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cE', name: 'من غير حد', code: 'T05', creditLimit: 0, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    { id: 'cF', name: 'بره التجارة', code: 'X99', creditLimit: 100000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
  ],
  erp_sales_orders: [
    { id: 'oA', customerId: 'cA', total: 95000, date: '2026-08-01', items: [{ productId: 'p1', qty: 5, unitPrice: 19000, status: 'delivered', deliveredAt: '2026-08-01' }] },
    { id: 'oB', customerId: 'cB', total: 60000, date: '2026-11-25', items: [{ productId: 'p1', qty: 5, unitPrice: 12000, status: 'delivered', deliveredAt: '2026-11-25' }] },
    { id: 'oC', customerId: 'cC', total: 20000, date: '2026-11-20', items: [{ productId: 'p1', qty: 5, unitPrice: 4000, status: 'delivered', deliveredAt: '2026-11-20' }] },
    { id: 'oD', customerId: 'cD', total: 70000, date: '2026-11-01', items: [{ productId: 'p1', qty: 5, unitPrice: 14000, status: 'delivered', deliveredAt: '2026-11-01' }] },
    { id: 'oF', customerId: 'cF', total: 95000, date: '2026-08-10', items: [{ productId: 'p1', qty: 5, unitPrice: 19000, status: 'delivered', deliveredAt: '2026-08-10' }] },
  ],
  erp_checks: [
    { id: 'k1', customerId: 'cA', receiptId: 'r1', amount: 25000, checkNumber: '111', dueDate: plus(3), status: 'holding' },
    { id: 'k2', customerId: 'cB', receiptId: 'r2', amount: 12000, checkNumber: '222', dueDate: plus(-5), status: 'delivered_office' },
    { id: 'k3', customerId: 'cC', receiptId: 'r3', amount: 9000, checkNumber: '333', dueDate: plus(30), status: 'holding' },
    { id: 'k4', customerId: 'cC', receiptId: 'r4', amount: 5000, checkNumber: '444', dueDate: plus(-40), status: 'cleared' },
  ],
  erp_products: [{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 1000, category: 'عام' }],
  erp_settings: { tradeDealers: ['T01', 'T02', 'T03', 'T04', 'T05'] },
};

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 1300 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { await d.accept(); });
  await p.goto(BASE + '/index.html'); await sleep(700);
  await p.evaluate((s, t) => {
    localStorage.clear();
    Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
    // نثبّت "النهاردة" للاختبار
    const RD = Date; const fixed = new RD(2026, 11, 6, 12, 0, 0);
    Date.now = () => fixed.getTime();
    // @ts-ignore
    window.__today = t;
  }, seed, today);
  await p.reload(); await sleep(1500);

  const read = () => p.evaluate(() => {
    const g = (id) => [...document.querySelectorAll('#al_body > div')].find((d) => d.querySelector('div') && d.querySelector('div').textContent.includes(id));
    const sec = (label) => {
      const divs = [...document.querySelectorAll('#al_body > div')];
      const d = divs.find((x) => x.textContent.includes(label));
      if (!d) return null;
      const items = [...d.querySelectorAll('li')].map((li) => li.innerText.replace(/\s+/g, ' ').trim());
      return { head: d.querySelector('div').innerText.replace(/\s+/g, ' ').trim(), items, text: d.innerText.replace(/\s+/g, ' ').trim() };
    };
    return {
      summary: document.getElementById('al_summary').innerText.replace(/\s+/g, ' ').trim(),
      credit: sec('حد الائتمان'), overdue: sec('فات استحقاقها'), soon: sec('مستحقة قريب'), stopped: sec('وقفوا الشراء'),
      ratio: document.getElementById('al_ratio').value, days: document.getElementById('al_days').value, months: document.getElementById('al_months').value,
      hiddenMentions: [...document.querySelectorAll('#al_body .muted')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()).filter((t) => t.includes('برّه التجارة')),
    };
  });

  let R = await read();
  say('SUMMARY', R.summary);
  say('CREDIT', R.credit);
  say('OVERDUE', R.overdue);
  say('SOON', R.soon);
  say('STOPPED', R.stopped);
  say('DEFAULTS', { ratio: R.ratio, days: R.days, months: R.months });

  ok(R.ratio === '85' && R.days === '7' && R.months === '3', 'الافتراضي ظاهر في الحقول (85 / 7 / 3)');
  ok(/قربوا من حد الائتمان \(2\)/.test(R.credit.head), 'قسم الحد الائتماني فيه 2 (قريب + متعدي)', R.credit.head);
  ok(R.credit.items.some((t) => t.includes('تاجر قريب') && t.includes('95%')), 'قريب من الحد ظاهر بنسبته', R.credit.items);
  ok(R.credit.items.some((t) => t.includes('تاجر متعدي') && t.includes('تعدّى الحد')), 'متعدّي الحد ظاهر بالمبلغ الزيادة', R.credit.items);
  ok(!R.credit.items.some((t) => t.includes('تاجر مرتاح')), 'اللي بعيد عن الحد مش ظاهر');
  ok(!R.credit.items.some((t) => t.includes('تاجر كاش')), 'عميل الكاش مش ظاهر');
  ok(!R.credit.items.some((t) => t.includes('من غير حد')), 'اللي من غير حد مش ظاهر');
  ok(!R.credit.items.some((t) => t.includes('بره التجارة')), 'برّه التجارة مخفي مع «التجارة بس»');
  ok(R.hiddenMentions.some((t) => t.includes('+ 1')), 'البرّه التجارة متعدّد ومعلن مش مخفي بصمت', R.hiddenMentions);
  ok(R.overdue.items.length === 1 && R.overdue.items[0].includes('222'), 'شيك فات استحقاقه واحد (222)', R.overdue.items);
  ok(R.soon.items.length === 1 && R.soon.items[0].includes('111'), 'شيك مستحق قريب واحد (111)', R.soon.items);
  ok(!R.soon.items.some((t) => t.includes('333')), 'الشيك البعيد (30 يوم) مش ظاهر');
  ok(!R.overdue.items.some((t) => t.includes('444')), 'الشيك المتحصّل مش ظاهر');
  ok(R.stopped.items.some((t) => t.includes('تاجر قريب') && t.includes('آخر شراء 01/08/2026')), 'وقف شراء: آخر شراء بتاريخه', R.stopped.items);
  ok(!R.stopped.items.some((t) => t.includes('تاجر مرتاح')), 'اللي بيشتري لسه مش في وقف الشراء');
  ok(/عليه 95,000/.test(R.stopped.items.join(' ')), 'سطر وقف الشراء فيه المديونية');

  await p.screenshot({ path: SHOT });

  // ---- تغيير الحدود ----
  await p.evaluate(() => { const el = document.getElementById('al_ratio'); el.value = '98'; el.dispatchEvent(new Event('input')); });
  await sleep(300); await p.click('#al_save');
  await sleep(400);
  R = await read();
  ok(R.credit.items.length === 1 && R.credit.items[0].includes('تاجر متعدي'), 'نسبة 98%: القريب (95%) خرج والمتعدّي فضل', R.credit.items);

  await p.evaluate(() => { const el = document.getElementById('al_days'); el.value = '1'; el.dispatchEvent(new Event('input')); });
  await sleep(300); await p.click('#al_save');
  await sleep(400);
  R = await read();
  ok(R.soon.items.length === 0, 'أيام = 1: مفيش شيك «قريب» (111 فاضل 3 أيام)', R.soon);

  await p.evaluate(() => { const el = document.getElementById('al_months'); el.value = '6'; el.dispatchEvent(new Event('input')); });
  await sleep(300); await p.click('#al_save');
  await sleep(400);
  R = await read();
  ok(R.stopped.items.length === 0, 'شهور = 6: مفيش وقف شراء', R.stopped);

  // ---- الحفظ بعد الريلود ----
  await p.reload(); await sleep(1400);
  R = await read();
  ok(R.ratio === '98' && R.days === '1' && R.months === '6', 'الحدود اتحفظت بعد الريلود', { ratio: R.ratio, days: R.days, months: R.months });

  // ---- رجّع الافتراضي ----
  await p.click('#al_reset'); await sleep(500);
  R = await read();
  ok(R.ratio === '85' && R.days === '7' && R.months === '3', 'زر الافتراضي رجّع 85/7/3', { ratio: R.ratio, days: R.days, months: R.months });
  ok(R.credit.items.length === 2, 'بعد الرجوع للافتراضي رجع 2 في الحد الائتماني', R.credit.items.length);

  // ---- التجارة بس off ----
  await p.click('#al_trade'); await sleep(500);
  R = await read();
  ok(R.credit.items.some((t) => t.includes('بره التجارة')), 'شيل «التجارة بس» بيوّر التاجر اللي برّه', R.credit.items);
  await p.click('#al_trade'); await sleep(400);

  // ---- الداتا الفاضية ----
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await sleep(1400);
  const empty = await p.evaluate(() => document.getElementById('al_summary').innerText.replace(/\s+/g, ' ').trim());
  say('EMPTY', empty);
  ok(/مفيش تجار مسجلين/.test(empty), 'داتا فاضية: بيقول مفيش تجار مسجلين');
  ok(/مفيش أي شيك مسجل/.test(empty), 'داتا فاضية: بيقول مفيش شيكات');
  ok(/مفيش مبيعات مسلَّمة/.test(empty), 'داتا فاضية: بيقول مفيش مبيعات مسلَّمة');
  await p.screenshot({ path: SHOT.replace('.png', '-empty.png') });

  // تجار موجودين بس من غير أي حد ائتمان مكتوب: التنبيه بيفضل ساكت ويقول السبب
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أ', code: 'T01', creditLimit: 0, payType: 'credit', openingBalance: 0 }]));
  });
  await p.reload(); await sleep(1300);
  const noLimit = await p.evaluate(() => document.getElementById('al_summary').innerText.replace(/\s+/g, ' ').trim());
  say('NO_LIMIT', noLimit);
  ok(/مفيش حد ائتمان مكتوب/.test(noLimit), 'من غير حد ائتمان: بيقول الحد مش مكتوب ومش بيدّعي تنبيه', noLimit);

  // ---- اللينكات المباشرة ----
  await p.evaluate((s) => { localStorage.clear(); Object.entries(s).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v))); }, seed);
  await p.goto(BASE + '/customers.html?c=cA'); await sleep(1500);
  const hl = await p.evaluate(() => { const tr = document.querySelector('#custBody tr[data-id="cA"]'); return tr ? { bg: tr.style.background, text: tr.innerText.split('\n')[0] } : null; });
  say('DEEPLINK_CUSTOMER', hl);
  ok(!!hl && hl.text.includes('تاجر قريب') && /255, 244, 204/.test(hl.bg.replace('#FFF4CC', '255, 244, 204')), 'customers.html?c=cA بيفتح التاجر ويعلّمه', hl);

  await p.goto(BASE + '/checks.html?check=k2'); await sleep(1500);
  const hl2 = await p.evaluate(() => { const tr = document.querySelector('#body tr[data-id="k2"]'); return tr ? { bg: tr.style.background, text: tr.innerText.replace(/\s+/g, ' ').slice(0, 80) } : null; });
  say('DEEPLINK_CHECK', hl2);
  ok(!!hl2 && hl2.text.includes('222'), 'checks.html?check=k2 بيفتح الشيك ويعلّمه', hl2);

  await b.close();
  console.log(fails ? `\nFAILURES: ${fails}` : '\nALL PASS');
  process.exit(fails ? 1 : 0);
})();
