// عقود التجار: إدخال أرقام السلابس والبوتاجاز لكل تاجر مع عقده، وحساب الموقف والفاضل من 1/1 لحد النهاردة،
// ومن غير أي حقول ائتمان/خصم/أيام دفع/مدة عقد.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1366, height: 1000 });
  const errs = [];
  p.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  p.on('dialog', async (d) => { errs.push('DIALOG ' + d.message()); await d.accept(); });

  const Y = new Date().getFullYear();
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  await p.evaluate((Y) => {
    localStorage.clear();
    const now = new Date().toISOString();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', createdAt: now, name: 'تاجر ألفا', code: '8200100014', category: 'تجارة', payType: 'credit', creditLimit: 2000000, discountRate: 10, checkDays: 60, openingBalance: 0, changeLog: [] },
      { id: 'c2', createdAt: now, name: 'تاجر بيتا', code: '8200100021', category: 'تجارة', payType: 'credit', creditLimit: 1000000, discountRate: 7, checkDays: 30, openingBalance: 0, changeLog: [] },
    ]));
    localStorage.setItem('erp_products', JSON.stringify([
      { id: 'p1', createdAt: now, name: 'بوتاجاز 90', sku: 'HGV1F8Y52S', basePrice: 11400, category: 'MDA | بوتاجازات', unit: 'قطعة' },
      { id: 'p2', createdAt: now, name: 'شفاط', sku: 'DWB96', basePrice: 11400, category: 'MDA | شفاطات', unit: 'قطعة' },
    ]));
    const day = `${Y}-02-10`;
    localStorage.setItem('erp_sales_orders', JSON.stringify([
      { id: 'o1', createdAt: now, customerId: 'c1', date: day, invoiceNo: '501', orderNumber: '', status: 'delivered', discountRate: 0, total: 0,
        items: [{ productId: 'p1', qty: 10, unitPrice: 11400, status: 'delivered', deliveredAt: day }] },
      { id: 'o2', createdAt: now, customerId: 'c2', date: day, invoiceNo: '502', orderNumber: '', status: 'delivered', discountRate: 0, total: 0,
        items: [{ productId: 'p2', qty: 5, unitPrice: 11400, status: 'delivered', deliveredAt: day }] },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['8200100014', '8200100021'] }));
    localStorage.setItem('erp_dealer_contracts', JSON.stringify({ c1: { year: Y, slabs: [100000, 300000, 600000], cookers: 20 } }));
  }, Y);

  await p.goto(BASE + '/contracts.html', { waitUntil: 'networkidle2' });
  await sleep(1200);

  const r = await p.evaluate(() => {
    const readRow = (tr) => {
      const tds = [...tr.children];
      const num = (i) => tds[i].innerText.trim();
      return {
        name: num(0), code: num(1), achieved: num(2), reached: num(3),
        focusSel: tr.querySelector('select.focus-in').value,
        focusNote: (tr.querySelector('.focus-note') || {}).innerText ? tr.querySelector('.focus-note').innerText.trim() : '',
        slabIn: [0, 1, 2].map((i) => (tr.querySelector(`input[data-k="slab${i}"]`) || {}).value || ''),
        slabState: [0, 1, 2].map((i) => tds[6 + i * 2].innerText.trim()),
      };
    };
    const rows = [...document.querySelectorAll('#ckTbl tbody tr')].map(readRow);
    const cook = [...document.querySelectorAll('#ckCook tbody tr')].map((tr) => [...tr.children].map((td) => (td.querySelector('input') ? td.querySelector('input').value : td.innerText.trim())));
    return { rows, text: document.body.innerText, cook, kpis: document.getElementById('ckKpis').innerText };
  });

  ok(r.rows.length === 2, 'جدول السلابس فيه صف لكل تاجر', r.rows.length);
  const a = r.rows.find((x) => x.code === '8200100014') || { slabIn: [], slabState: [] };
  ok(a.achieved === '100,000', 'المحقق للتاجر ألفا = 100,000 صافي (114,000 ÷ 1.14)', a.achieved);
  ok(a.reached === 'Slab 1', 'ألفا عدّى السلاب 1', a.reached);
  ok(/اتحقق/.test(a.slabState[0]), 'سلاب 1 عند ألفا اتحقق', a.slabState[0]);
  ok(/200,000/.test(a.slabState[1]), 'فاضل ألفا للسلاب 2 = 200,000', a.slabState[1]);
  ok(/500,000/.test(a.slabState[2]), 'فاضل ألفا للسلاب 3 = 500,000', a.slabState[2]);
  const b2 = r.rows.find((x) => x.code === '8200100021') || { slabIn: [], slabState: [] };
  ok(b2.achieved === '50,000', 'المحقق لبيتا = 50,000', b2.achieved);
  ok(b2.reached === '—' && b2.slabIn[0] === '', 'بيتا من غير أرقام: مفيش موقف ولا رقم سلاب', [b2.reached, b2.slabIn[0]]);
  ok(a.focusSel === '0' && a.focusNote === '—', 'ألفا: سلاب العقد مش محددة في الأول', [a.focusSel, a.focusNote]);
  const cook = r.cook.find((x) => x[1] === '8200100014') || [];
  ok(cook[2] === '20', 'مستهدف بوتاجاز ألفا 20', cook[2]);
  ok(cook[3] === '10', 'بوتاجاز ألفا المسلَّم = 10', cook[3]);
  ok(cook[4] === '10', 'فاضل بوتاجاز ألفا = 10', cook[4]);
  ok(!/حد الائتمان|نسبة الخصم|أيام الدفع|مدة العقد|متعاقد/.test(r.text), 'مفيش حد ائتمان ولا نسبة خصم ولا أيام دفع ولا بيانات عقد', r.text.slice(0, 120));
  ok(/\+1%/.test(r.text) && /\+2%/.test(r.text) && /\+3%/.test(r.text), 'الخصم الإضافي لكل سلاب ظاهر (1% / 2% / 3%)');

  await p.evaluate(() => {
    const set = (cid, k, v) => { const el = document.querySelector(`input.slab-in[data-cid="${cid}"][data-k="${k}"]`); el.value = String(v); };
    set('c2', 'slab0', 40000); set('c2', 'slab1', 90000); set('c2', 'slab2', 150000); set('c2', 'cookers', 8);
  });
  await p.click('#ckSave');
  await sleep(700);
  const saved = await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('erp_dealer_contracts')); return { keys: Object.keys(o), c2: o['c2|' + new Date().getFullYear()], legacyC1: o.c1 }; });
  ok(saved.c2 && saved.c2.slabs[0] === 40000 && saved.c2.cookers === 8, 'أرقام بيتا اتحفظت في عقد السنة', saved.c2);
  ok(saved.legacyC1 && saved.legacyC1.slabs[1] === 300000, 'عقد ألفا القديم (صيغة قديمة) ما اتغيّرش', saved.legacyC1);
  const after = await p.evaluate(() => [...document.querySelectorAll('#ckTbl tbody tr')].map((tr) => ({ code: tr.children[1].innerText.trim(), reached: tr.children[3].innerText.trim(), s1: tr.children[6].innerText.trim() })));
  const b3 = after.find((x) => x.code === '8200100021') || {};
  ok(b3.reached === 'Slab 1', 'بعد الحفظ بيتا عدّى السلاب 1 (50,000 ≥ 40,000)', b3.reached);
  ok(/اتحقق/.test(b3.s1 || ''), 'سلاب 1 بيتا بقى اتحقق بعد الحفظ', b3.s1);

  // سلاب العقد: ألفا على Slab 2 (لسه) وبعدين على Slab 1 (حقّقها)
  await p.evaluate(() => {
    const sel = document.querySelector('select.focus-in[data-cid="c1"]');
    sel.value = '2';
  });
  await p.click('#ckSave');
  await sleep(600);
  let st = await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#ckTbl tbody tr')].find((x) => x.children[1].innerText.trim() === '8200100014');
    return { sel: tr.querySelector('select.focus-in').value, txt: tr.children[4].innerText.trim(), saved: (JSON.parse(localStorage.getItem('erp_dealer_contracts'))['c1|' + new Date().getFullYear()] || {}).focus };
  });
  ok(st.sel === '2' && st.saved === 2, 'سلاب العقد لألفا اتحفظ (Slab 2)', st);
  ok(/Slab 2/.test(st.txt) && /فاضل/.test(st.txt), 'لما سلاب العقد لسه ما اتحققش بيقول فاضل قد إيه', st.txt);
  await p.evaluate(() => { document.querySelector('select.focus-in[data-cid="c1"]').value = '1'; });
  await p.click('#ckSave');
  await sleep(600);
  st = await p.evaluate(() => {
    const tr = [...document.querySelectorAll('#ckTbl tbody tr')].find((x) => x.children[1].innerText.trim() === '8200100014');
    return { txt: tr.children[4].innerText.trim(), kpi: document.getElementById('ckKpis').innerText };
  });
  ok(/حقّق سلاب العقد/.test(st.txt), 'لما يحقق سلاب العقد بتظهر علامة واضحة', st.txt);
  ok(/حقّقوا سلاب العقد/.test(st.kpi), 'KPI «حقّقوا سلاب العقد» موجود', st.kpi.replace(/\n/g, ' | '));
  ok(errs.length === 0, 'مفيش أخطاء كونسول', errs.slice(0, 3));

  // سنة تانية: عقد 2026 ما يتمسحش لما نحفظ في 2027
  const Y2 = (new Date().getFullYear()) + 1;
  await p.select('#ckYear', String(Y2));
  await sleep(400);
  await p.evaluate((Y2) => { const el = document.querySelector('input.slab-in[data-cid="c1"][data-k="slab0"]'); el.value = '777000'; el.dispatchEvent(new Event('input', { bubbles: true })); }, Y2);
  await p.click('#ckSave');
  await sleep(600);
  const two = await p.evaluate(() => JSON.parse(localStorage.getItem('erp_dealer_contracts')));
  const Ynow = new Date().getFullYear();
  ok(two['c1|' + Y2] && two['c1|' + Y2].slabs[0] === 777000, 'عقد سنة ' + Y2 + ' اتحفظ لوحده', two['c1|' + Y2]);
  ok(!two['c1|' + Ynow] || two['c1|' + Ynow].slabs[0] === 100000, 'عقد ' + Ynow + ' ما اتغيّرش لما حفظنا في ' + Y2, two['c1|' + Ynow]);
  const back = await p.evaluate(() => { document.querySelector('#ckYear').value = String(new Date().getFullYear()); document.querySelector('#ckYear').dispatchEvent(new Event('change')); return true; });
  await sleep(400);
  const rowsBack = await p.evaluate(() => [...document.querySelectorAll('#ckTbl tbody tr')].map((tr) => ({ code: tr.children[1].innerText.trim(), s1: (tr.querySelector('input[data-k="slab0"]') || {}).value })));
  ok((rowsBack.find((x) => x.code === '8200100014') || {}).s1 === '100000', 'رجوع لسنة ' + Ynow + ' بيعرض أرقامها الأصلية', rowsBack);

  console.log('\npass ' + pass + ' / fail ' + fail);
  await b.close();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); process.exit(2); });
