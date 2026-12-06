// اختبارات جولة المراجعة التانية: حالة «بيانات غير كافية» في التوقع، ونسخة اللي قبل الاستيراد والرجوع ليها.
// التشغيل: سيرفر محلي على 8801 من جذر المشروع ثم node tests/review-round-2.js
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (k, v) => console.log(k + ':', v);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage(); await p.setViewport({ width: 1500, height: 1200 });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });

  // ملف تاني بيتستورد فوق الأول (تاجر واحد بس، عشان الفرق يبان)
  const v2 = {
    source: 'fixture-v2',
    dealers: { Z: 'Zeta' },
    dealerMonth: { 'Z|2026-10': [5, 500], 'Z|2026-11': [5, 500] },
    modelMonth: {}, dealerModelMonth: {}, range: ['2026-10-01', '2026-11-30'],
  };
  fs.writeFileSync('/tmp/v2-history.json', JSON.stringify(v2));

  await p.goto('http://localhost:8801/history.html'); await sleep(700);
  await p.evaluate(() => {
    localStorage.clear();
    const dm = {};
    // A: بيانات كاملة 2025 + 2026 (يناير..نوفمبر) + ديسمبر جزئي
    for (let m = 1; m <= 12; m++) dm['A|2025-' + String(m).padStart(2, '0')] = [10, 1000];
    for (let m = 1; m <= 11; m++) dm['A|2026-' + String(m).padStart(2, '0')] = [10, 1500];
    dm['A|2026-12'] = [3, 300];
    // D: شهر واحد مكتمل بس (2026-09) — بيانات مش كافية للتوقع
    dm['D|2026-09'] = [4, 400];
    const months = [...new Set(Object.keys(dm).map((k) => k.split('|')[1]))].sort();
    const payload = { source: 'fixture-v1', range: ['2025-01-01', '2026-12-06'], months, dealers: { A: 'Alpha', D: 'Delta' }, dealerMonth: dm, modelMonth: {}, dealerModelMonth: {}, importedAt: '2026-12-01T00:00:00Z', counts: {} };
    localStorage.setItem('erp_settings', JSON.stringify({ erp_sales_history: payload }));
  });
  await p.reload(); await sleep(1200);

  // ---------- 1) التوقع: بيانات غير كافية ----------
  await p.evaluate(() => { document.querySelector('[data-htab="hFcPanel"]').click(); });
  await p.evaluate(() => { const i = document.querySelector('#fMonth'); i.value = '2027-01'; i.dispatchEvent(new Event('change')); });
  await sleep(400);
  const fRows = await p.evaluate(() => [...document.querySelectorAll('#fOut tbody tr')].map((tr) => [...tr.children].map((td) => (td.querySelector('input') ? 'in:' + td.querySelector('input').placeholder : td.innerText.trim())).join(' | ')));
  say('F_ROWS', JSON.stringify(fRows, null, 1));

  // ---------- 2) استيراد ملف تاني: حجم قبل/بعد + نسخة ----------
  const before = await p.evaluate(() => Math.round((JSON.stringify(JSON.parse(localStorage.getItem('erp_settings')).erp_sales_history).length * 2) / 1024));
  say('SIZE_BEFORE_KB', before);
  const inp = await p.$('#hFile');
  await inp.uploadFile('/tmp/v2-history.json');
  await sleep(900);
  await p.evaluate(() => document.querySelector('#hApply').click());
  await sleep(900);
  say('APPLY_ALERT', dialogs[dialogs.length - 1]);
  const snap = await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('erp_settings')); const q = s.erp_sales_history__prev; return q ? { dealers: Object.keys(q.data.dealers || {}), at: q.at, bytes: q.bytes } : null; });
  say('SNAPSHOT', JSON.stringify(snap));
  say('RESTORE_BTN', await p.evaluate(() => !!document.querySelector('#hRestore')));
  say('STORED_AFTER', (await p.evaluate(() => document.querySelector('#hStored').innerText)).replace(/\s+/g, ' ').slice(0, 400));

  // ---------- 3) الرجوع للنسخة ----------
  await p.evaluate(() => document.querySelector('#hRestore').click());
  await sleep(900);
  say('RESTORE_ALERT', dialogs[dialogs.length - 1]);
  const back = await p.evaluate(() => { const h = JSON.parse(localStorage.getItem('erp_settings')).erp_sales_history; return { source: h.source, dealers: Object.keys(h.dealers || {}), range: h.range }; });
  say('AFTER_RESTORE', JSON.stringify(back));
  say('PENDING_KEY_LEFT', await p.evaluate(() => !!JSON.parse(localStorage.getItem('erp_settings')).erp_sales_history__pending));

  await p.screenshot({ path: '/tmp/t/r2-history.png', fullPage: false });
  await b.close();
})();
