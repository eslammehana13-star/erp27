// تواريخ الساب: قارئ واحد لكل البرنامج، البداية من الكشف نفسه، تاريخ كل عميل لوحده،
// وحرس النسخة الاحتياطية قبل أي تطبيق بيغيّر أرقام.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m, extra) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m, extra === undefined ? '' : JSON.stringify(extra)); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
  const p = await b.newPage(); await p.setViewport({ width: 1400, height: 950 });
  const dialogs = [];
  p.on('dialog', async (d) => { dialogs.push(d.message()); try { await d.accept(); } catch (e) {} });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded' }); await sleep(400);

  // ---------- 1) القارئ نفسه ----------
  const cases = await p.evaluate(async () => {
    const m = await import('/sap-dates.js?v=r1');
    const D = (v, o) => m.parseSapDay(v, o);
    return {
      iso: D('2026-02-01'), isoLoose: D('2026-2-1'), isoTime: D('2026-02-01T10:00:00'),
      dot: D('1.2.2026'), slash: D('1/2/2026'), dash: D('1-2-2026'), slashUs: D('1/15/2026'), slashBig: D('25/12/2026'),
      big: D('25.12.2026'), us: D('12/25/2026'),
      bad1313: D('13/13/2026'), bad3102: D('31/02/2026'), badLeap: D('29/02/2026'), leapOk: D('29/02/2024'),
      empty: D(''), junk: D('اتنين فبراير'),
      mFirst: D('1.2.2026', { monthFirst: true }),
      serial: D(46000, { excelSerial: true }), serialOff: D(46000),
      monthIso: m.parseSapMonth('2026-05'), monthFromDate: m.parseSapMonth('13.05.2026'), monthDec: m.parseSapMonth('31.12.2026'),
      monthBad: m.parseSapMonth('13/13/2026'), monthJunk: m.parseSapMonth('كلام'),
    };
  });
  ok(cases.iso === '2026-02-01', 'ISO زي ما هو', cases.iso);
  ok(cases.isoLoose === '2026-02-01', 'ISO بأرقام من غير صفر', cases.isoLoose);
  ok(cases.isoTime === '2026-02-01', 'ISO مع وقت', cases.isoTime);
  ok(cases.dot === '2026-02-01', '"1.2.2026" = 1 فبراير (يوم/شهر)', cases.dot);
  ok(cases.slash === '2026-01-02', '"1/2/2026" = 2 يناير (شرطة مائلة = شهر/يوم زي ملفاته)', cases.slash);
  ok(cases.dash === '2026-02-01', '"1-2-2026" = 1 فبراير (زي النقطة)', cases.dash);
  ok(cases.slashUs === '2026-01-15', '"1/15/2026" = 15 يناير', cases.slashUs);
  ok(cases.slashBig === '2026-12-25', '"25/12/2026" = 25 ديسمبر (القيمة بتحكم)', cases.slashBig);
  ok(cases.big === '2026-12-25', '"25.12.2026" = 25 ديسمبر', cases.big);
  ok(cases.us === '2026-12-25', '"12/25/2026" شهر/يوم بالاستنتاج من القيمة', cases.us);
  ok(cases.bad1313 === '', '"13/13/2026" مرفوض', cases.bad1313);
  ok(cases.bad3102 === '', '"31/02/2026" مرفوض', cases.bad3102);
  ok(cases.badLeap === '', '"29/02/2026" مرفوض (مش سنة كبيسة)', cases.badLeap);
  ok(cases.leapOk === '2024-02-29', '"29/02/2024" مقبول', cases.leapOk);
  ok(cases.empty === '' && cases.junk === '', 'الفاضي والكلام مرفوض', [cases.empty, cases.junk]);
  ok(cases.mFirst === '2026-01-02', 'شيت البروموتر بيفضل شهر/يوم (سلوك محفوظ)', cases.mFirst);
  ok(cases.serial !== '' && cases.serialOff === '', 'رقم إكسل يتقرا بس في المسار اللي بيقراه', [cases.serial, cases.serialOff]);
  ok(cases.monthIso === '2026-05', 'شهر من YYYY-MM', cases.monthIso);
  ok(cases.monthFromDate === '2026-05', 'شهر من تاريخ يوم/شهر', cases.monthFromDate);
  ok(cases.monthDec === '2026-12', 'شهر من 31.12.2026', cases.monthDec);
  ok(cases.monthBad === '' && cases.monthJunk === '', 'شهر مستحيل مرفوض', [cases.monthBad, cases.monthJunk]);

  // ---------- 2) قارئ واحد بس في البرنامج ----------
  const src = await p.evaluate(async () => {
    const files = ['erp-data-layer.js', 'sap-accounts.html', 'promos.html', 'sap-sellout.js', 'price-list.js'];
    const out = {};
    for (const f of files) out[f] = await (await fetch('/' + f + '?cb=' + Math.random())).text();
    return out;
  });
  const usesParser = (f) => /from '\.\/sap-dates\.js/.test(src[f]);
  const localParser = (f) => /\[\\?\/\.\]\(\\d\{1,2\}\)|\[\.\/-\]\(\\d\{1,2\}\)/.test(src[f]);
  ['erp-data-layer.js', 'sap-accounts.html', 'promos.html', 'sap-sellout.js', 'price-list.js'].forEach((f) => {
    ok(usesParser(f) && !localParser(f), `${f}: بيمر من القارئ الموحّد ومفيش نسخة محلية`, { usesParser: usesParser(f), local: localParser(f) });
  });

  // ---------- 2b) نفس الحالات من مسار معاينة الساب ----------
  const soaDates = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const one = (txt) => {
      const parsed = m.parseSoaWorkbook({ sheets: [
        { name: 'Summary', rows: [['T01', 'تاجر أول', 0]] },
        { name: 'كشف', rows: [['Account', 'Document Number', 'Posting Date', 'Document Type', 'Amount in local currency'], ['T01', '1', txt, 'Collection', -100]] },
      ] });
      const sh = parsed.sheets[0];
      return sh && sh.rows && sh.rows[0] ? sh.rows[0].date : '(مفيش)';
    };
    return { slash: one('1/2/2026'), dot: one('1.2.2026'), us: one('1/15/2026'), big: one('25/12/2026'), bad: one('13/13/2026') };
  });
  ok(soaDates.slash === '2026-01-02', 'معاينة الساب: 1/2/2026 = 2 يناير', soaDates.slash);
  ok(soaDates.dot === '2026-02-01', 'معاينة الساب: 1.2.2026 = 1 فبراير', soaDates.dot);
  ok(soaDates.us === '2026-01-15', 'معاينة الساب: 1/15/2026 = 15 يناير', soaDates.us);
  ok(soaDates.big === '2026-12-25', 'معاينة الساب: 25/12/2026 = 25 ديسمبر', soaDates.big);
  ok(soaDates.bad === '', 'معاينة الساب: 13/13/2026 مرفوض', soaDates.bad);

  // ---------- 3) بداية المقارنة من الكشف نفسه ----------
  const froms = await p.evaluate(async () => {
    const m = await import('/erp-data-layer.js?v=rz2');
    const mk = (date, kind) => ({ sheets: [{ name: 'S1', asOf: date, rows: [{ date, type: 'Invoice', kind: kind || 'invoice', amount: 100 }] }] });
    const y2027 = mk('2027-02-01');
    const y2026 = mk('2026-02-01');
    const withOpen = { sheets: [{ name: 'S1', asOf: '2027-02-01', rows: [{ date: '2026-12-31', type: 'Beginning balance', kind: 'opening', amount: 0 }, { date: '2027-02-01', type: 'Invoice', kind: 'invoice', amount: 100 }] }] };
    return {
      d2027: m.soaDefaultFrom(y2027), d2026: m.soaDefaultFrom(y2026), dOpen: m.soaDefaultFrom(withOpen),
      from2027: m.previewSoaSync(y2027).from, fromOpen: m.previewSoaSync(withOpen).from,
    };
  });
  ok(froms.d2027 === '2027-01-01', 'كشف 2027 يبدأ المقارنة من 2027-01-01', froms.d2027);
  ok(froms.from2027 === '2027-01-01', 'المعاينة نفسها بتبدأ 2027-01-01', froms.from2027);
  ok(froms.d2026 === '2026-01-01', 'كشف 2026 زي الأول (مفيش تغيير)', froms.d2026);
  ok(froms.dOpen === '2027-01-01' && froms.fromOpen === '2027-01-01', 'صف الرصيد الافتتاحي مش بيجرّ البداية لورا', [froms.dOpen, froms.fromOpen]);

  // ---------- 4) تاريخ كل عميل لوحده في جدول الفحص ----------
  await p.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([
      { id: 'c1', name: 'تاجر أول', code: 'T01', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
      { id: 'c2', name: 'تاجر تاني', code: 'T02', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' },
    ]));
    localStorage.setItem('erp_sap_statements', JSON.stringify([
      { id: 's1', customerId: 'c1', account: 'T01', sapName: 'تاجر أول', asOf: '2026-11-30', balance: 1000, rows: [], savedAt: '2026-12-01T00:00:00Z' },
      { id: 's2', customerId: 'c2', account: 'T02', sapName: 'تاجر تاني', asOf: '2026-12-31', balance: 2000, rows: [], savedAt: '2026-12-01T00:00:00Z' },
    ]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T01', 'T02'] }));
  });
  await p.goto(BASE + '/sap-accounts.html', { waitUntil: 'domcontentloaded' }); await sleep(1600);
  const check = await p.evaluate(() => ({
    summary: (document.getElementById('checkSummary') || {}).textContent || '',
    dates: [...document.querySelectorAll('#checkBody tr')].map((tr) => (tr.children[1] || {}).textContent || ''),
    heads: [...document.querySelectorAll('thead th')].map((th) => th.textContent.trim()),
  }));
  ok(/2026-11-30/.test(check.summary) && /2026-12-31/.test(check.summary), 'الهيدر بيقول المدى لما التواريخ مختلفة', check.summary.slice(0, 120));
  ok(check.dates.includes('2026-11-30') && check.dates.includes('2026-12-31'), 'كل عميل بتاريخ كشفه في صفه', check.dates);
  ok(check.heads.includes('تاريخ الكشف'), 'عمود تاريخ الكشف ظاهر', check.heads);

  // ---------- 2c) نفس الحالات من تاب كشف الساب نفسه (ملف حقيقي على الشاشة) ----------
  const tabDates = await p.evaluate(async () => {
    const w = await import('/xlsx-writer.js?v=r4');
    const out = {};
    for (const txt of ['1/2/2026', '1.2.2026', '1/15/2026', '25/12/2026', '13/13/2026']) {
      const blob = w.buildXlsxMulti([
        { name: 'Summary', rows: [['Balance as of 31.12.2026'], ['Account', 'Name', 'Balance'], ['100001', 'تاجر أول', -100]] },
        { name: 'كشف', rows: [['Account', 'Document Number', 'Posting Date', 'Document Type', 'Amount', 'Text'], ['100001', '900001', txt, 'Collection', -100, 'تحصيل']] },
      ]);
      const dt = new DataTransfer();
      dt.items.add(new File([blob], 'st.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const inp = document.getElementById('file'); // تاب كشف الساب
      inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 900));
      const cell = document.querySelector('#matchBody tr .dtspan');
      out[txt] = cell ? cell.textContent.trim() : '(مفيش)';
    }
    return out;
  });
  ok(tabDates['1/2/2026'] === '2026-01-02', 'تاب كشف الساب: 1/2/2026 = 2 يناير', tabDates['1/2/2026']);
  ok(tabDates['1.2.2026'] === '2026-02-01', 'تاب كشف الساب: 1.2.2026 = 1 فبراير', tabDates['1.2.2026']);
  ok(tabDates['1/15/2026'] === '2026-01-15', 'تاب كشف الساب: 1/15/2026 = 15 يناير', tabDates['1/15/2026']);
  ok(tabDates['25/12/2026'] === '2026-12-25', 'تاب كشف الساب: 25/12/2026 = 25 ديسمبر', tabDates['25/12/2026']);
  ok(/بدون تاريخ/.test(tabDates['13/13/2026'] || ''), 'تاب كشف الساب: 13/13/2026 مرفوض وظاهر «بدون تاريخ»', tabDates['13/13/2026']);


  // ---------- 4b) رصيد فاضي أو تاريخ مستحيل في مسار اللصق: يتخطّى بتحذير، مش صفر ومش مختفي ----------
  const pasteRes = await p.evaluate(async () => {
    window.__alerts = [];
    window.alert = (m) => { window.__alerts.push(String(m)); };
    document.getElementById('bPaste').value = 'T01\t\t2026-01-01\nT01\t500\t2026-01-01\nT02\t\t31/02/2026';
    document.getElementById('bPasteGo').click();
    await new Promise((r) => setTimeout(r, 700));
    const m = await import('/erp-data-layer.js?v=rz2');
    return {
      rows: m.getAll(m.STORAGE_KEYS.BALANCE_ENTRIES).map((r) => ({ customerId: r.customerId, date: r.date, amount: r.amount })),
      out: (document.getElementById('bImportOut') || {}).textContent || '',
    };
  });
  ok(pasteRes.rows.length === 1 && pasteRes.rows[0].amount === 500, 'الرصيد الفاضي مااتحفظش صفر: سطر واحد بس اتسجل (500)', pasteRes.rows);
  ok(/الرصيد فاضي/.test(pasteRes.out), 'والسطر اللي رصيده فاضي ظاهر بتحذير صريح', pasteRes.out.slice(0, 400));
  ok(/بدون تاريخ/.test(pasteRes.out) && /31\/02\/2026/.test(pasteRes.out), 'والتاريخ المستحيل ظاهر «بدون تاريخ» بالتاريخ اللي في الملف', pasteRes.out.slice(0, 400));

  // ---------- 4c) رسالة رفض تاريخ القطع بتقول مدى التواريخ ----------
  const cutMsg = await p.evaluate(() => {
    window.__alerts = [];
    window.alert = (m) => { window.__alerts.push(String(m)); };
    const d = document.getElementById('cutDate'); if (!d) return ['(مفيش خانة تاريخ القطع)'];
    d.value = '2027-01-15';
    document.getElementById('btnCutPrev').click();
    return window.__alerts;
  });
  ok(cutMsg.some((m) => /2026-11-30/.test(m) && /2026-12-31/.test(m)), 'رفض تاريخ القطع بيسمّي مدى تواريخ الملفات', cutMsg);

  // ---------- 5) حرس النسخة الاحتياطية قبل التطبيق ----------
  const wbOk = await p.evaluate(async () => {
    // ملف كشف ساب صغير من الكاتب بتاع البرنامج نفسه، وبنتأكد إن البداية اتحددت من الكشف
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c5', name: 'تاجر خمسة', code: 'T05', payType: 'credit', openingBalance: 0, createdAt: '2025-01-01T00:00:00Z' }]));
    localStorage.setItem('erp_settings', JSON.stringify({ tradeDealers: ['T05'] }));
    const { buildXlsxMulti } = await import('/xlsx-writer.js?v=r4');
    const blob = buildXlsxMulti([
      { name: 'Summary', rows: [['الكود', 'الاسم', 'الرصيد'], ['T05', 'تاجر خمسة', 500]] },
      { name: 'كشف T05', rows: [['Account', 'Document Number', 'Posting Date', 'Document Type', 'Amount in local currency', 'Text'], ['T05', '900002', '01.02.2027', 'Collection', -200, 'تحصيل']] },
    ]);
    const file = new File([blob], 'soa-2027.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const dt = new DataTransfer(); dt.items.add(file);
    const input = document.getElementById('soaFile'); input.files = dt.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('soaRun').click(); // الزرار هو اللي بيقرا ويقارن
    return true;
  });
  await sleep(2500);
  const afterUpload = await p.evaluate(() => ({
    from: (document.getElementById('soaFrom') || {}).value || '',
    boxes: document.querySelectorAll('#soaOut .soa-chk').length,
  }));
  ok(wbOk && afterUpload.from === '2027-01-01', 'البداية اتحددت من الكشف نفسه (2027-01-01)', afterUpload.from);
  ok(afterUpload.boxes > 0, 'الحركة الناقصة ظهرت قابلة للتحديد', afterUpload.boxes);

  // نخلي النسخة الاحتياطية تفشل: التطبيق لازم يتوقف قبل أي تغيير
  await p.evaluate(() => {
    // بنمسك رسايل الصفحة بنفسها: alert بعد confirm بيتوه في التقاط الحوار
    window.__alerts = [];
    window.alert = (m) => { window.__alerts.push(String(m)); };
    window.confirm = () => true;
    window.__realCreate = URL.createObjectURL;
    URL.createObjectURL = () => { throw new Error('التنزيل اتمنع'); };
    document.querySelectorAll('#soaOut .soa-chk').forEach((c) => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); });
  });
  await sleep(300);
  await p.evaluate(() => { const b = document.getElementById('soaApply'); if (b) b.click(); });
  await sleep(1200);
  const afterFail = await p.evaluate(() => ({
    rows: JSON.parse(localStorage.getItem('erp_ledger_adjustments') || '[]').length,
    alerts: window.__alerts || [],
  }));
  ok(afterFail.alerts.some((m) => /النسخة الاحتياطية/.test(m)), 'رسالة واضحة إن النسخة الاحتياطية فشلت', afterFail.alerts);
  ok(afterFail.rows === 0, 'ومفيش أي تعديل اتطبق', afterFail.rows);

  // ونرجّع التنزيل ونطبّق فعلاً: لازم يعدّي ويكتب الحركة
  await p.evaluate(() => { URL.createObjectURL = window.__realCreate; document.querySelectorAll('#soaOut .soa-chk').forEach((c) => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); });
  await sleep(300);
  await p.evaluate(() => { const b = document.getElementById('soaApply'); if (b) b.click(); });
  await sleep(2500);
  const afterOk = await p.evaluate(() => JSON.parse(localStorage.getItem('erp_ledger_adjustments') || '[]').length);
  ok(afterOk > 0, 'لما النسخة تنجح التطبيق بيعدّي ويسجل الحركة', afterOk);

  ok(errs.length === 0, 'مافيش أخطاء في الصفحة', errs);
  console.log(`\n${fail === 0 ? 'ALL PASS' : 'FAILURES'} — ${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
