// تصدير Excel حقيقي: بنضغط أزرار التصدير ونمسك الملفات، وبعدها بنفك ضغطها وندوّر على أيقونات HTML جوه الخلايا.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const fs = require('fs');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const OUT = '/tmp/xlsx';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

const SEED = `
  localStorage.clear();
  const cust = [{ id: 'c1', name: 'تاجر اختبار', code: '8200100014', payType: 'credit' }, { id: 'c2', name: 'تاجر تاني', code: '8200100015', payType: 'credit' }];
  const prod = [{ id: 'p1', name: 'بوتاجاز 5 شعلة', sku: 'BGS412234', category: 'بوتاجازات', price: 12999 }];
  const orders = [{ id: 'o1', customerId: 'c1', date: '2026-11-10', invoiceNo: '1001', orderNumber: '9001', status: 'delivered', discountRate: 5,
    items: [{ productId: 'p1', qty: 4, unitPrice: 12999, status: 'delivered', deliveredAt: '2026-11-12' }] }];
  const returns = [{ id: 'r1', orderId: 'o1', date: '2026-11-20', items: [{ productId: 'p1', qty: 1, unitPrice: 12999 }] }];
  const checks = [{ id: 'ck1', customerId: 'c1', amount: 20000, checkNumber: '555', bankName: 'بنك مصر', dueDate: '2026-12-01', status: 'holding', deliveryType: 'office' }];
  localStorage.setItem('erp_customers', JSON.stringify(cust));
  localStorage.setItem('erp_products', JSON.stringify(prod));
  localStorage.setItem('erp_sales_orders', JSON.stringify(orders));
  localStorage.setItem('erp_returns', JSON.stringify(returns));
  localStorage.setItem('erp_checks', JSON.stringify(checks));
  localStorage.setItem('erp_settings', JSON.stringify({ erp_sales_history: { importedAt: '2026-11-30', dealerMonth: { '8200100014|2026-11': 40 }, months: ['2026-11'] } }));
`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));

  for (const page of ['reports.html', 'manager.html', 'checks.html', 'prices.html', 'analytics.html']) {
    await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' });
    await p.evaluate(SEED);
    await p.reload({ waitUntil: 'networkidle2' });
    const got = await p.evaluate(async () => {
      const blobs = [];
      const names = [];
      const orig = URL.createObjectURL;
      const origClick = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () { if (this.download) names.push(this.download); return origClick.call(this); };
      URL.createObjectURL = (blob) => { blobs.push(blob); return orig.call(URL, blob); };
      const btns = [...document.querySelectorAll('button')].filter((x) => /excel|xlsx|تنزيل|سحب/i.test(x.textContent || ''));
      for (const btn of btns.slice(0, 4)) { try { btn.click(); } catch (e) {} await new Promise((r) => setTimeout(r, 250)); }
      URL.createObjectURL = orig;
      HTMLAnchorElement.prototype.click = origClick;
      const out = [];
      for (const bl of blobs) {
        const buf = new Uint8Array(await bl.arrayBuffer());
        let s = ''; for (let i = 0; i < buf.length; i++) s += String.fromCharCode(buf[i]);
        out.push(btoa(s));
      }
      return { count: out.length, labels: btns.slice(0, 4).map((x) => (x.textContent || '').trim().slice(0, 30)), data: out, names };
    });
    got.data.forEach((d, i) => fs.writeFileSync(`${OUT}/${page.replace('.html', '')}-${i}.b64`, d));
    console.log(`${page}: ${got.count} ملف — الأزرار: ${JSON.stringify(got.labels)}`);
    if (got.labels.length) ok(got.count > 0, `${page}: فيه ملف Excel اتصدّر فعلاً`);
    else console.log(`   (مفيش زرار تصدير ظاهر في ${page} بالبيانات الحالية — اتخطّى)`);
    const dirty = (got.names || []).filter((n) => /[<>]|class=|data-ic|&lt;/.test(n));
    ok(dirty.length === 0, `${page}: أسماء الملفات نضيفة${dirty.length ? ' → ' + dirty.join(' | ') : (got.names && got.names.length ? ' (' + got.names[0] + ')' : '')}`);
  }
  ok(fs.readdirSync(OUT).filter((f) => f.endsWith('.b64')).length >= 3, '3 ملفات Excel حقيقية على الأقل اتصدّرت');
  ok(errs.length === 0, `مفيش أخطاء JS وقت التصدير${errs.length ? ': ' + errs.slice(0, 2).join('; ') : ''}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
