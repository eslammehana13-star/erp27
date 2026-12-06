// قايمة الأسعار الحقيقية + مطابقة الساب: القارئ الجديد بيقرأ ملفه من غير رفض،
// وجدول الخصم المستنتج بيوري الثقة وعدد السطور، وكليك «استخدم النسبة» بيتسجل في سجل التغييرات.
// التشغيل: سيرفر محلي على 8801 من جذر المشروع ثم node tests/price-list-real-file.js
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1300 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  // ---------- ١) قايمة الأسعار الحقيقية ----------
  await p.goto('http://localhost:8801/prices.html'); await sleep(700);
  await p.evaluate(() => localStorage.clear());
  await p.reload(); await sleep(800);
  const f = await p.$('#files');
  await f.uploadFile('/downloads/file-b69304e9.xlsx');
  await sleep(3000);
  say('PL_INFO', (await p.evaluate(() => document.querySelector('#fileInfo').innerText)).replace(/\s+/g, ' ').slice(0, 200));
  const pv = await p.evaluate(() => document.querySelector('#preview').innerText.replace(/\s+/g, ' '));
  say('PL_PREVIEW', pv.slice(0, 500));
  say('PL_BAD_HEADER', /هيدر ناقص/.test(pv));
  say('PL_HAS_APPLY', await p.evaluate(() => !!document.querySelector('#btnApply')));
  if (await p.$('#btnApply')) { await p.evaluate(() => document.querySelector('#btnApply').click()); await sleep(2500); }
  say('PL_APPLY_ALERT', (dialogs[dialogs.length - 1] || '').replace(/\n/g, ' / ').slice(0, 300));
  say('PL_CURRENT_COUNT', await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('erp_settings') || '{}'); const h = s.erp_price_history; return h && h.models ? Object.keys(h.models).length : 0; }));

  // ---------- ٢) مطابقة الساب ----------
  await p.goto('http://localhost:8801/sap-orders.html'); await sleep(700);
  const g = await p.$('#file');
  await g.uploadFile('/downloads/file-eb4101fb.xlsx');
  await sleep(3000);
  const head = await p.evaluate(() => [...document.querySelectorAll('#out table thead th')].map((t) => t.innerText.trim()).join(' | '));
  say('SAP_RATE_HEADERS', head);
  const rows = await p.evaluate(() => [...document.querySelectorAll('#out table tbody tr')].slice(0, 5).map((tr) => [...tr.children].map((td) => td.innerText.trim()).join(' | ')));
  say('SAP_RATE_ROWS', JSON.stringify(rows, null, 1));
  const btns = await p.evaluate(() => document.querySelectorAll('.use-rate').length);
  say('SAP_USE_BUTTONS', btns);
  if (btns) {
    await p.evaluate(() => document.querySelector('.use-rate').click());
    await sleep(900);
    say('SAP_CLICK_ALERT', (dialogs[dialogs.length - 1] || '').replace(/\n/g, ' / ').slice(0, 200));
    const aud = await p.evaluate(() => { const a = JSON.parse(localStorage.getItem('erp_audit_log') || '[]'); const last = a[a.length - 1]; return last ? { action: last.action, details: last.details, date: last.date } : null; });
    say('AUDIT_LAST', JSON.stringify(aud));
  }
  await p.screenshot({ path: '/tmp/t/r2-sap.png' });
  await b.close();
})();
