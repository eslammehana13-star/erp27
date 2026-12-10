// لو قايمة الأصناف اتغيّرت والصفحة مفتوحة، الحفظ لازم يرجّع التاب لمزامنة شغالة
// (مش يعتمد على إن السطر الفاضي الجديد طلع بنفس بصمة التحميل بالظبط).
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const L = await b.newPage(), K = await b.newPage();
  for (const p of [L, K]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { try { await d.accept(); } catch (e) {} }); }
  const errs = []; L.on('pageerror', (e) => errs.push(e.message));
  await L.evaluateOnNewDocument(() => { try { sessionStorage.setItem('__baseReloads', String((+sessionStorage.getItem('__baseReloads') || 0) + 1)); } catch (e) {} });

  await L.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);
  await L.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر أول', code: 'T01', creditLimit: 900000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف أول', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await L.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await K.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);

  // سعر أول صنف في القايمة بيتغيّر والصفحة مفتوحة (زي ما يحصل من تاب تاني أو تعديل سعر)
  const changed = await L.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('erp_products') || '[]');
    raw[0].basePrice = 777;
    localStorage.setItem('erp_products', JSON.stringify(raw));
    return raw[0].basePrice;
  });
  await sleep(300);
  await L.evaluate(() => sessionStorage.setItem('__baseReloads', '0'));

  // حفظ فاتورة من نفس التاب
  await L.evaluate(() => {
    const sel = document.getElementById('s_customer');
    sel.value = 'c1'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('bulkPaste').value = 'P1 3';
    document.getElementById('btnBulkImport').click();
  });
  await sleep(400);
  await L.evaluate(() => { const btn = document.querySelector('button[type="submit"]'); if (btn) btn.click(); });
  await sleep(1600);
  const rowAfter = await L.evaluate(() => {
    const rows = [...document.querySelectorAll('#lineItems .line-item')];
    return rows.map((r) => [...r.querySelectorAll('input,select')].map((x) => String(x.value)).join('/'));
  });
  ok(changed === 777, 'سعر الصنف الأول اتغيّر لـ777 والصفحة مفتوحة', changed);
  ok(rowAfter.length === 1, 'بعد الحفظ فيه سطر واحد فاضي', rowAfter);
  ok(rowAfter[0] && rowAfter[0].includes('777'), 'السطر الفاضي الجديد جاي بسعر القايمة الجديد (777) مش القديم', rowAfter);

  // تاب تاني بيسجّل فاتورة: التاب ده لازم يحدّث نفسه
  await K.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 5, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(4500);
  const reloads = +(await L.evaluate(() => sessionStorage.getItem('__baseReloads') || '0').catch(() => '0'));
  ok(reloads >= 1, 'التاب فضل بيتزامن بعد الحفظ (اتعمل ريلود) حتى مع تغيّر القايمة', { reloads });
  ok(errs.length === 0, 'صفر أخطاء JS', errs.slice(0, 2));
  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
