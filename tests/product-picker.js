// قايمة اختيار الأصناف بالماوس في شاشة الفاتورة الجديدة: الفتح، فلتر الفاميلي، البحث، الإضافة، ومنع تكرار السطر.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('dialog', async (d) => await d.accept());

  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'الصفا', code: '8200100014', createdAt: '2026-01-01T00:00:00Z', category: 'تجارة', payType: 'credit', discountRate: 0, openingBalance: 0 }]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', createdAt: now, sku: 'HGV1F8Y52S', name: 'بوتاجاز 90 ستانلس', category: 'MDA | بوتاجازات', basePrice: 11400 },
      { id: 'p2', createdAt: now, sku: 'HGV1F8Y60S', name: 'بوتاجاز 60 ستانلس', category: 'MDA | بوتاجازات', basePrice: 9800 },
      { id: 'p3', createdAt: now, sku: 'SHW22A1', name: 'شفاط 90 سم', category: 'MDA | شفاطات', basePrice: 4200 },
      // بوتاجاز جاي من ملف الأسعار من غير تصنيف مخزّن — المفروض يطلع من خريطة الفاميلي
      { id: 'p5', createdAt: now, sku: 'HGV1F8Y52S', name: 'بوتاجاز 90 ستانلس 5 شعلة', category: '', basePrice: 11400 },
      { id: 'p6', createdAt: now, sku: 'HGP3I8W50S', name: 'بوتاجاز 50 غاز', category: '', basePrice: 7600 },
      { id: 'p7', createdAt: now, sku: 'ZZZNOTINMAP1', name: 'صنف مش في الخريطة', category: '', basePrice: 500 },
    ]));
    const atpDate = now;
    localStorage.setItem('erp_stock_status_log', JSON.stringify([
      { id: 'a1', productId: 'p1', atp: 10, orders: 3, remaining: 7, incoming: 0, date: atpDate },
      { id: 'a2', productId: 'p2', atp: 4, orders: 1, remaining: 3, incoming: 0, date: atpDate },
      { id: 'a3', productId: 'p3', atp: 12, orders: 0, remaining: 12, incoming: 0, date: atpDate },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014'], atpLatestBatch: { date: atpDate, count: 3 } }));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(1400);
  await p.evaluate(() => { document.getElementById('s_customer').value = 'c1'; });

  await p.click('#btnPickProduct'); await sleep(400);
  const opened = await p.evaluate(() => ({
    open: document.getElementById('prodPickOverlay').classList.contains('open'),
    fams: [...document.querySelectorAll('.pk-fam')].map((x) => x.textContent.trim()),
    cols: [...document.querySelectorAll('#prodPickBody th, #pkBody')].length ? [...document.querySelectorAll('.pk-wrap th')].map((t) => t.textContent.trim()) : [],
    rows: document.querySelectorAll('#pkBody tr[data-pick]').length,
  }));
  ok(opened.open, 'زرار «صنف من القايمة» بيفتح القايمة', opened);
  ok(opened.rows === 6, 'القايمة بتعرض كل الأصناف', opened);
  ok(opened.fams.length === 4 && opened.fams[0].includes('الكل'), 'أزرار الفاميلي ظاهرة كلها مرة واحدة + «الكل»', opened.fams);
  ok(opened.cols.join('|') === 'الكود|الوصف|السعر|المتاح', 'أعمدة القايمة: كود، وصف، سعر، متاح', opened.cols);

  await p.evaluate(() => [...document.querySelectorAll('.pk-fam')].find((x) => x.textContent.includes('شفاطات')).click());
  await sleep(300);
  const fam = await p.evaluate(() => ({ rows: [...document.querySelectorAll('#pkBody tr[data-pick]')].map((t) => t.dataset.pick), on: (document.querySelector('.pk-fam.on') || {}).textContent }));
  ok(fam.rows.length === 1 && fam.rows[0] === 'p3', 'الضغط على فاميلي بيفلتر القايمة على طول', fam);

  // بوتاجازات جاية من خريطة الفاميلي (تصنيفها المخزّن فاضي) لازم تطلع تحت «بوتاجازات»
  const cookerTab = await p.evaluate(() => {
    const btn = [...document.querySelectorAll('.pk-fam')].find((x) => x.textContent.trim() === 'بوتاجازات');
    if (!btn) return null;
    btn.click();
    return [...document.querySelectorAll('#pkBody tr[data-pick]')].map((t) => t.dataset.pick);
  });
  ok(cookerTab && cookerTab.includes('p5') && cookerTab.includes('p6'), 'أكواد البوتاجاز اللي تصنيفها فاضي بتطلع تحت «بوتاجازات» من خريطة الفاميلي', cookerTab);

  // اللي مش في الخريطة ولا في التصنيف بيروح «غير مصنف» (آخر تاب)
  const unmapped = await p.evaluate(() => {
    const fams = [...document.querySelectorAll('.pk-fam')].map((x) => x.textContent.trim());
    const btn = [...document.querySelectorAll('.pk-fam')].find((x) => x.textContent.trim() === 'غير مصنف');
    if (!btn) return { fams, rows: null };
    btn.click();
    return { fams, last: fams[fams.length - 1], rows: [...document.querySelectorAll('#pkBody tr[data-pick]')].map((t) => t.dataset.pick) };
  });
  ok(unmapped.rows && unmapped.rows.includes('p7'), 'الصنف اللي مش في الخريطة بيطلع تحت «غير مصنف»', unmapped);
  ok(unmapped.last === 'غير مصنف', '«غير مصنف» آخر تاب', unmapped.fams);

  await p.evaluate(() => [...document.querySelectorAll('.pk-fam')].find((x) => x.textContent.includes('الكل')).click());
  await p.type('#pkSearch', 'بوتاجاز');
  await sleep(300);
  const search = await p.evaluate(() => [...document.querySelectorAll('#pkBody tr[data-pick]')].map((t) => t.dataset.pick));
  ok(search.length === 4 && search.includes('p1') && !search.includes('p3'), 'البحث بالكتابة جوه القايمة بيفلتر', search);

  await p.evaluate(() => document.querySelector('#pkBody tr[data-pick="p1"]').click());
  await sleep(300);
  const add1 = await p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')].map((r) => ({ pid: r.querySelector('.line-product').value, qty: r.querySelector('.line-qty').value, price: r.querySelector('.line-price').value })));
  ok(add1.length === 1 && add1[0].pid === 'p1' && add1[0].qty === '1' && add1[0].price === '11400', 'الضغط على الصنف بينزّله سطر بسعر افتراضي', add1);

  await p.evaluate(() => document.querySelector('#pkBody tr[data-pick="p1"]').click());
  await sleep(250);
  const add2 = await p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')].map((r) => ({ pid: r.querySelector('.line-product').value, qty: r.querySelector('.line-qty').value })));
  ok(add2.length === 1 && add2[0].qty === '2', 'نفس الصنف تاني بيزوّد الكمية مش سطر مكرر', add2);

  await p.evaluate(() => { const q = document.getElementById('pkSearch'); q.value = ''; q.dispatchEvent(new Event('input')); });
  await sleep(200);
  await p.evaluate(() => document.querySelector('#pkBody tr[data-pick="p3"]').click());
  await sleep(250);
  const add3 = await p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')].map((r) => r.querySelector('.line-product').value));
  ok(add3.length === 2 && add3[1] === 'p3', 'صنف مختلف بينزل سطر جديد', add3);

  // المتاح في القايمة بيخصم اللي في الفاتورة
  const avail = await p.evaluate(() => {
    const tr = document.querySelector('#pkBody tr[data-pick="p1"]');
    return tr ? tr.querySelector('.pk-avail').innerText.replace(/\s+/g, ' ').trim() : '';
  });
  ok(/فيها 2/.test(avail), 'عمود المتاح بيعرض كمية الفاتورة الحالية', avail);

  // بعد سطر جديد، الصنف الموجود لازم يتزوّد مش سطر مكرر (الأولوية للسطر المستعمل)
  await p.evaluate(() => document.querySelector('#pkBody tr[data-pick="p1"]').click());
  await sleep(250);
  const again = await p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')].map((r) => ({ pid: r.querySelector('.line-product').value, qty: r.querySelector('.line-qty').value, fresh: r.dataset.fresh === '1' })));
  ok(again.filter((x) => x.pid === 'p1').length === 1 && again.find((x) => x.pid === 'p1').qty === '3', 'الصنف الموجود بيتزوّد حتى لو فيه سطر فاضي', again);

  // Enter وبحث فاضي: مفيش إضافة
  await p.evaluate(() => { const q = document.getElementById('pkSearch'); q.value = ''; q.dispatchEvent(new Event('input')); q.focus(); });
  const beforeEnter = await p.evaluate(() => document.querySelectorAll('#lineItems .line-item').length);
  await p.keyboard.press('Enter'); await sleep(250);
  const afterEnter = await p.evaluate(() => document.querySelectorAll('#lineItems .line-item').length);
  ok(beforeEnter === afterEnter, 'Enter وبحث فاضي ما بيضيفش حاجة', { beforeEnter, afterEnter });

  // Enter بكود كامل بيضيف الصنف المطابق
  await p.type('#pkSearch', 'HGV1F8Y60S'); await sleep(300);
  await p.keyboard.press('Enter'); await sleep(300);
  const byCode = await p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')].map((r) => r.querySelector('.line-product').value));
  ok(byCode.includes('p2'), 'Enter بكود كامل بيضيف الصنف المطابق', byCode);

  // Esc بيقفل من أي مكان
  await p.evaluate(() => document.body.click());
  await p.keyboard.press('Escape'); await sleep(250);
  ok((await p.evaluate(() => document.getElementById('prodPickOverlay').classList.contains('open'))) === false, 'Esc بيقفل القايمة من أي مكان');

  await p.click('#btnPickProduct'); await sleep(400);
  await p.evaluate(() => document.getElementById('pkClose').click());
  await sleep(200);
  ok((await p.evaluate(() => document.getElementById('prodPickOverlay').classList.contains('open'))) === false, 'زر الإغلاق بيقفل القايمة');

  ok(errs.length === 0, 'مفيش أخطاء JS', errs.slice(0, 3));
  console.log(`\n${fail ? 'FAILURES' : 'ALL PASS'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
