// صندوق «استيراد سريع» في الفواتير: الكود الأول وبعده الكمية، والفاصل تاب/فاصلة/مسافة،
// وأرقام عربية بتتحوّل، ومفيش سطر بيتخطّى في صمت — كل سطر متخطّى بيتقال وليه.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2', timeout: 60000 });
  await p.evaluate(() => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', createdAt: now, name: 'تاجر', code: '8200100014', payType: 'credit', category: 'تجارة', openingBalance: 0, creditLimit: 0, discountRate: 0, checkDays: 60, phone: '', changeLog: [] }]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', createdAt: now, name: 'بوتاجاز', sku: 'BGS412234A', category: 'MDA | بوتاجازات', unit: 'قطعة', basePrice: 12999 },
      { id: 'p2', createdAt: now, name: 'غسالة', sku: 'DWF6014', category: 'MDA | غسالات', unit: 'قطعة', basePrice: 9999 },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({}));
  });
  await p.goto(BASE + '/invoices.html', { waitUntil: 'networkidle2' });
  await new Promise((r) => setTimeout(r, 1800));

  const run = (text) => p.evaluate(async (t) => {
    document.querySelectorAll('#lineItems .line-item [data-remove], #lineItems .line-item .line-del').forEach((x) => x.click());
    await new Promise((r) => setTimeout(r, 150));
    document.getElementById('bulkResult').style.display = 'none';
    document.getElementById('bulkPaste').value = t;
    document.getElementById('btnBulkImport').click();
    await new Promise((r) => setTimeout(r, 350));
    const rows = [...document.querySelectorAll('#lineItems .line-item')]
      .map((r) => ({ p: (r.querySelector('.line-product') || {}).value, q: (r.querySelector('.line-qty') || {}).value }))
      .filter((r) => r.p);
    return { rows, result: (document.getElementById('bulkResult').innerText || '').replace(/\s+/g, ' ').trim() };
  }, text);

  // ===== الفواصل المقبولة =====
  for (const [label, text] of [['تاب', 'BGS412234A\t12'], ['مسافة', 'BGS412234A 12'], ['فاصلة', 'BGS412234A,12'], ['فاصلة عربية', 'BGS412234A،12']]) {
    const r = await run(text);
    ok(r.rows.length === 1 && String(r.rows[0].q) === '12', `الفاصل: ${label} — اتضاف صنف واحد بكمية 12`, r);
  }

  // ===== الأرقام العربية بتتحوّل =====
  const ar = await run('BGS412234A ٥');
  ok(ar.rows.length === 1 && String(ar.rows[0].q) === '5', 'الكمية بأرقام عربية (٥) بتتحوّل لـ5 وبتتضاف', ar);

  // ===== الكود بحروف وأرقام، وحالة الحروف مش بتفرق =====
  const lc = await run('bgs412234a 5');
  ok(lc.rows.length === 1 && lc.rows[0].p === 'p1', 'الكود بحروف صغيرة بيتطابق (BGS412234A)', lc);

  // ===== الكود مش موجود: رسالة فيها رقم السطر والكود =====
  const nf = await run('WGA244ZREG 3');
  ok(nf.rows.length === 0 && /السطر 1/.test(nf.result) && /WGA244ZREG/.test(nf.result) && /اتخطّى/.test(nf.result),
    'كود مش موجود: رسالة «السطر 1 … مش موجود في الأصناف — اتخطّى»', nf);

  // ===== الترتيب مقلوب: رسالة واضحة بدل ما يتخطّى في صمت =====
  const rev = await run('12 BGS412234A');
  ok(rev.rows.length === 0 && /الترتيب مقلوب/.test(rev.result), 'الترتيب مقلوب: رسالة «الترتيب مقلوب»', rev);

  // ===== سطر من غير كمية =====
  const noQty = await run('BGS412234A');
  ok(noQty.rows.length === 0 && /مفيهوش كمية/.test(noQty.result), 'سطر من غير كمية: رسالة «مفيهوش كمية»', noQty);

  // ===== ملخص قبل الحفظ: هيتضاف كذا واتخطّى كذا من كذا =====
  const mix = await run('BGS412234A\t2\nDWF6014\t3\nWGA244ZREG\t4');
  ok(mix.rows.length === 2 && /هيتضاف صنفين/.test(mix.result) && /واتخطّى سطر واحد من 3/.test(mix.result),
    'ملخص مختلط: «هيتضاف صنفين، واتخطّى سطر واحد من 3» + سبب السطر', mix);

  // ===== السطور الفاضية مش خطأ =====
  const blank = await run('BGS412234A\t2\n\nDWF6014\t3');
  ok(blank.rows.length === 2 && /اتخطّى 0 سطر من 2/.test(blank.result), 'السطور الفاضية بتتجاهل ومش بتتحسب خطأ', blank);

  ok(errs.length === 0, 'صفر أخطاء JS' + (errs.length ? ': ' + errs.join(' | ') : ''));
  ok(dialogs.length === 0, 'مفيش نوافذ alert بتحبس الشغل' + (dialogs.length ? ': ' + JSON.stringify(dialogs) : ''));

  await b.close();
  console.log('\nbulk-import: ' + pass + ' ok, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
