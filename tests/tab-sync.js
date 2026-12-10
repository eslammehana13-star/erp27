// تابين مفتوحين: تاب A بيسجّل فاتورة، وتاب B المفروض يحدّث أرقامه لوحده — ومن غير ما يلمس خانة بيكتب فيها المستخدم.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// قراءة آمنة: الصفحة ممكن تعمل ريلود في نفس اللحظة اللي بنقرأ فيها (المزامنة شغالة)،
// فبنعيد المحاولة بدل ما الاختبار يقع بـ«Execution context was destroyed».
const safeEval = async (p, fn, arg) => {
  for (let i = 0; i < 8; i++) {
    try { return await p.evaluate(fn, arg); }
    catch (e) {
      if (!/Execution context was destroyed|Cannot find context|Target closed|detached|Session closed/i.test(String(e))) throw e;
      await sleep(500);
    }
  }
  throw new Error('الصفحة فضلت بتعمل ريلود ومقدرناش نقرأ');
};
const today = new Date().toISOString().slice(0, 10);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const A = await b.newPage(); const B = await b.newPage();
  for (const p of [A, B]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { await d.accept(); }); }
  const bal = async (p) => {
    for (let i = 0; i < 8; i++) {
      const v = await p.evaluate(() => {
        const tr = document.querySelector('#custBody tr');
        if (!tr) return null;
        const t = [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).find((x) => /\d[\d,]*\.\d{2}\s*المتاح/.test(x));
        return t || null;
      }).catch(() => null);
      if (v) return v;
      await sleep(400);
    }
    return null;
  };
  await A.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(500);
  await A.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: 'T01', creditLimit: 500000, payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_products', JSON.stringify([{ id: 'p1', sku: 'P1', name: 'صنف', basePrice: 100, category: 'عام' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01'] }));
  });
  await A.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  await B.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(1200);
  const before = await bal(B);
  ok(!!before && before.startsWith('0.00'), 'قبل أي تعديل: التابة التانية بتقول 0.00', before);

  // تاب A يسجّل فاتورة مسلَّمة 1,000
  await A.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 10, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(3500);
  const afterB = await bal(B);
  ok(!!afterB && afterB.startsWith('1,000.00'), 'تاب B حدّث نفسه لوحده من غير ريلود يدوي', afterB);

  // تاب B فيه خانة بيكتب فيها المستخدم: مايتعملش ريلود
  await B.evaluate(() => { window.__tabMarker = 'alive'; });
  const input = await B.$('#custSearch');
  if (input) { await input.click(); await input.type('تاجر'); }   // بحث بيطابق اسم التاجر، فالصف بيفضل ظاهر
  await A.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 5, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(3500);
  const stillThere = await B.evaluate(() => window.__tabMarker === 'alive');
  const afterEdit = await bal(B);
  ok(stillThere, 'وانت بتكتب في خانة: مفيش ريلود (الصفحة ما اتمسحتش)', { marker: stillThere });
  ok(!!afterEdit && afterEdit.startsWith('1,000.00'), 'والرقم القديم فضل زي ما هو لحد ما تخلص كتابة', afterEdit);

  // بعد ما يخرج من الخانة ويمسح المسودة: التحديث بيوصل
  if (input) {
    await B.evaluate(() => {
      const el = document.querySelector('#custSearch');
      if (el) { el.value = el.defaultValue || ''; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); }
    });
    await sleep(2500);
  }
  const finalB = await bal(B);
  ok(!!finalB && finalB.startsWith('1,500.00'), 'بعد ما ساب الخانة: الرقم اتحدّث لـ1,500', finalB);

  // ── 1) حماية الحلقة: 10 تغييرات ورا بعض كل 700ms → مش أكتر من 5 ريلودات ومش أسرع من 4 ثواني
  const C = await b.newPage(); const D = await b.newPage();
  for (const p of [C, D]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { await d.accept(); }); }
  await D.evaluateOnNewDocument(() => { try { const a = JSON.parse(sessionStorage.getItem('__rts') || '[]'); a.push(Date.now()); sessionStorage.setItem('__rts', JSON.stringify(a)); } catch (e) { /* لا شيء */ } });
  await C.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(900);
  await D.goto(BASE + '/customers.html', { waitUntil: 'domcontentloaded' }); await sleep(1500);
  await D.evaluate(() => sessionStorage.setItem('__rts', '[]'));
  for (let i = 1; i <= 10; i++) {
    await C.evaluate((n) => localStorage.setItem('erp_tsync_probe', String(n)), i);
    await sleep(700);
  }
  await sleep(4500);
  const rts = await D.evaluate(() => JSON.parse(sessionStorage.getItem('__rts') || '[]'));
  const gaps = rts.slice(1).map((x, i) => x - rts[i]);
  const minGap = gaps.length ? Math.min(...gaps) : null;
  ok(rts.length >= 1 && rts.length <= 5 && (minGap === null || minGap >= 3900), 'حماية الحلقة: مش أكتر من 5 ريلودات ومش أسرع من 4 ثواني', { reloads: rts.length, minGap });

  // ── 2) صفحة الفواتير: خانات ليها قيم افتراضية (كمية 1، خصم 0، أيام 30، ضريبة 14) ما تمنعش التحديث
  const E = await b.newPage(); const F = await b.newPage();
  for (const p of [E, F]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { await d.accept(); }); }
  await F.evaluateOnNewDocument(() => { try { sessionStorage.setItem('__invReloads', String((+sessionStorage.getItem('__invReloads') || 0) + 1)); } catch (e) { /* لا شيء */ } });
  await E.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await F.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  const defaults = await F.evaluate(() => [...document.querySelectorAll('input,select,textarea')]
    .filter((el) => el.type !== 'hidden' && String(el.value) !== '')
    .map((el) => [el.id || el.name || el.className.slice(0, 10), el.value]).slice(0, 6));
  await F.evaluate(() => sessionStorage.setItem('__invReloads', '0'));
  await E.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 2, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(4000);
  const invReloads = +(await F.evaluate(() => sessionStorage.getItem('__invReloads') || '0'));
  ok(invReloads >= 1, 'صفحة الفواتير (فيها خانات بقيم افتراضية) بتحدّث لوحدها', { reloads: invReloads, defaults });

  // ── 3) سطر بيتضاف بالكود (استيراد أصناف) = شغل مش محفوظ: تاب تاني مايضحّيهوش
  const G = await b.newPage(); const H = await b.newPage();
  for (const p of [G, H]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { await d.accept(); }); }
  await H.evaluateOnNewDocument(() => { try { sessionStorage.setItem('__impReloads', String((+sessionStorage.getItem('__impReloads') || 0) + 1)); } catch (e) { /* لا شيء */ } });
  const rowList = (p) => p.evaluate(() => [...document.querySelectorAll('#lineItems .line-item')]
    .map((r) => [...r.querySelectorAll('input,select')].map((i) => String(i.value)).join('/'))
    .filter((s) => s.replace(/[\/|]/g, '') !== ''));
  await G.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await H.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await H.evaluate(() => sessionStorage.setItem('__impReloads', '0'));
  await H.evaluate(() => {
    document.getElementById('bulkPaste').value = 'P1 3\nP1 4';
    document.getElementById('btnBulkImport').click();
  });
  await sleep(500);
  const rowsAfterImport = await rowList(H);
  await G.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 7, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(4200);
  const rowsNow = await rowList(H);
  const impReloads = +(await H.evaluate(() => sessionStorage.getItem('__impReloads') || '0'));
  ok(impReloads === 0 && rowsAfterImport.length >= 2 && JSON.stringify(rowsNow) === JSON.stringify(rowsAfterImport),
    'صنفين اتضافوا بالكود مايتضحّوش لما تاب تاني يكتب', { reloads: impReloads, before: rowsAfterImport, after: rowsNow });

  // ── 4) خانة البحث (#s_customerSearch): بتحجب التحديث وهي متحددة، وأول ما تسيبها التحديث بيوصل
  const I = await b.newPage(); const J = await b.newPage();
  for (const p of [I, J]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { await d.accept(); }); }
  await J.evaluateOnNewDocument(() => { try { sessionStorage.setItem('__srchReloads', String((+sessionStorage.getItem('__srchReloads') || 0) + 1)); } catch (e) { /* لا شيء */ } });
  await I.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await J.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await J.evaluate(() => sessionStorage.setItem('__srchReloads', '0'));
  const sBox = await J.$('#s_customerSearch');
  if (sBox) { await sBox.click(); await sBox.type('T01'); }
  await I.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 9, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(3600);
  const srchWhileTyping = +(await J.evaluate(() => sessionStorage.getItem('__srchReloads') || '0'));
  ok(srchWhileTyping === 0, 'وانت بتكتب في خانة البحث: مفيش ريلود', srchWhileTyping);
  await J.evaluate(() => { const el = document.getElementById('s_customerSearch'); if (el) el.blur(); });
  await sleep(300);
  await I.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 11, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(3800);
  const srchAfterBlur = +(await J.evaluate(() => sessionStorage.getItem('__srchReloads') || '0'));
  ok(srchAfterBlur >= 1, 'بعد ما تسيب خانة البحث: الصفحة بتحدّث نفسها', srchAfterBlur);

  // ── 5) بعد حفظ فاتورة (الصفحة بتفضّي البنود): المزامنة لازم تفضل شغالة
  const K = await b.newPage(); const L = await b.newPage();
  for (const p of [K, L]) { await p.setViewport({ width: 1500, height: 1000 }); p.on('dialog', async (d) => { await d.accept(); }); }
  await L.evaluateOnNewDocument(() => { try { sessionStorage.setItem('__savReloads', String((+sessionStorage.getItem('__savReloads') || 0) + 1)); } catch (e) { /* لا شيء */ } });
  await K.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await L.goto(BASE + '/invoices.html', { waitUntil: 'domcontentloaded' }); await sleep(2200);
  await L.evaluate(() => sessionStorage.setItem('__savReloads', '0'));
  await L.evaluate(() => {
    const sel = document.getElementById('s_customer');
    sel.value = 'c1'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('bulkPaste').value = 'P1 3';
    document.getElementById('btnBulkImport').click();
  });
  await sleep(400);
  await L.evaluate(() => { const btn = document.querySelector('button[type="submit"]'); if (btn) btn.click(); });
  await sleep(1200);
  const rowsAfterSave = await safeEval(L, () => document.querySelectorAll('#lineItems .line-item').length);
  await K.evaluate(async (d) => {
    const m = await import('/erp-data-layer.js');
    const o = m.recordSale({ customerId: 'c1', items: [{ productId: 'p1', qty: 13, unitPrice: 100 }], date: d });
    m.updateOrderItemStatus(o.id, 0, 'delivered', d);
  }, today);
  await sleep(4000);
  const savReloads = +(await safeEval(L, () => sessionStorage.getItem('__savReloads') || '0'));
  // بعد الحفظ: البنود بتتفضّى ويفضل سطر واحد فاضي جاهز، والمزامنة لازم تكون اشتغلت
  ok(rowsAfterSave === 1 && savReloads >= 1, 'بعد الحفظ (والبنود اتفضّت ويفضل سطر فاضي) المزامنة لسه شغالة', { rowsAfterSave, reloads: savReloads });

  await b.close();
  console.log(fail ? `\nFAILURES: ${fail}` : '\nALL PASS');
  process.exit(fail ? 1 : 0);
})();
