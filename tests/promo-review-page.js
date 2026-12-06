// مراجعة مبيعات البرومو: جدول واحد لكل التجار، علم البرومو، فتح التاجر يشوف موديلاته، والملف بينزل بزرار.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1600, height: 1400 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('dialog', async (d) => { say('ALERT', d.message().replace(/\n/g, ' / ')); await d.accept(); });
  const client = await p.target().createCDPSession();
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl2' });

  // ١) قايمة الأسعار الأول عشان الأسعار تبقى موجودة
  await p.goto('http://localhost:8801/prices.html'); await sleep(700);
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await sleep(700);
  await (await p.$('#files')).uploadFile('/downloads/file-b69304e9.xlsx'); await sleep(3000);
  await p.evaluate(() => document.querySelector('#btnApply').click()); await sleep(1800);
  if (await p.$('#btnApplyDisc')) { await p.evaluate(() => document.querySelector('#btnApplyDisc').click()); await sleep(1800); }

  // ٢) عروض سارية في ديسمبر على موديلات موجودة في ملف الطلبيات
  await p.evaluate(() => {
    const st = JSON.parse(localStorage.getItem('erp_settings') || '{}');
    st.promos = [
      { id: 'p1', sku: 'BGS412234', rrp: 2000, promo: 1700, from: '2026-12-01', to: '2026-12-31', label: 'عرض ديسمبر' },
      { id: 'p2', sku: 'BCS711XXL', rrp: 5000, promo: 4200, from: '2026-12-01', to: '2026-12-31', label: 'عرض ديسمبر' },
      { id: 'p3', sku: 'BGL38GOLD', rrp: 3000, promo: 2500, from: '2026-11-01', to: '2026-11-30', label: 'عرض نوفمبر' },
    ];
    localStorage.setItem('erp_settings', JSON.stringify(st));
  });

  // ٣) صفحة البرومو
  await p.goto('http://localhost:8801/promos.html'); await sleep(800);
  await p.evaluate(() => { document.querySelector('[data-tab="t_promo"]').click(); });
  await p.evaluate(() => { const i = document.querySelector('#prMonth'); i.value = '2026-12'; i.dispatchEvent(new Event('change')); });
  await sleep(300);
  say('BEFORE_FILE', await p.evaluate(() => document.querySelector('#prOut').innerText.replace(/\s+/g, ' ').slice(0, 160)));

  await (await p.$('#prFile')).uploadFile('/downloads/file-eb4101fb.xlsx');
  await sleep(3500);
  say('KPI', await p.evaluate(() => [...document.querySelectorAll('#prOut .kpi')].map((k) => k.querySelector('.label').innerText + '=' + k.querySelector('.value').innerText).join(' | ')));
  const head = await p.evaluate(() => [...document.querySelectorAll('#prOut > table thead th')].map((t) => t.innerText.trim()).join(' | '));
  say('HEAD', head);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#prOut > table tbody tr')].slice(0, 6).map((tr) => [...tr.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ')));
  say('ROWS', JSON.stringify(rows, null, 1));
  say('PROMO_ROWS', await p.evaluate(() => [...document.querySelectorAll('#prOut > table tbody tr')].filter((tr) => /برومو/.test(tr.innerText)).length));

  // ٤) فتح تاجر
  await p.evaluate(() => { document.querySelector('#prOut > table tbody tr[data-i]').click(); });
  await sleep(500);
  const det = await p.evaluate(() => {
    const tr = document.querySelector('#prOut tr.pr-det');
    if (!tr) return null;
    return {
      head: [...tr.querySelectorAll('thead th')].map((t) => t.innerText.trim()),
      rows: [...tr.querySelectorAll('tbody tr')].slice(0, 4).map((r) => [...r.children].map((td) => td.innerText.replace(/\s+/g, ' ').trim()).join(' | ')),
      note: tr.querySelector('.muted') ? tr.querySelector('.muted').innerText.replace(/\s+/g, ' ').trim() : '',
    };
  });
  say('DETAIL', JSON.stringify(det, null, 1));
  await p.screenshot({ path: '/tmp/t/pr-review.png' });

  // ٥) التصدير
  await p.evaluate(() => document.querySelector('#prDl').click());
  await sleep(3000);
  await b.close();
})();
