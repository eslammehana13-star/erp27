// النسخة الاحتياطية: لازم تاخد erp_settings نفسه (قايمة الأسعار وتاريخها وتاريخ المبيعات جواه)
// وسيل أوت الساب ككائن، والاستعادة تبقى استبدال مش دمج، ولو الكتابة فشلت ترجّع كل حاجة زي ما كانت.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  const res = await p.evaluate(async () => {
    const out = {};
    const m = await import('./erp-data-layer.js?cb=' + Math.random());
    window.confirm = () => true;

    // 1) بيانات حقيقية بالشكل اللي البرنامج بيكتبه: قايمة الأسعار وتاريخها وتاريخ المبيعات جوه erp_settings
    localStorage.clear();
    m.initStorage();
    m.setSetting('erp_price_list', { listDate: '2026-12-01', models: [{ code: 'AAA1', price: 12999 }] });
    m.setSetting('erp_price_history', { models: { AAA1: [{ d: '2026-12-01', p: 12999 }] } });
    m.setSetting('erp_sales_history', { dealerMonth: { '8200100014|2026-11': 10 }, importedAt: '2026-12-01' });
    localStorage.setItem('erp_sap_sellout', JSON.stringify({ rows: [{ cc: '8200100014', code: 'AAA1', qty: 5 }], importedAt: '2026-12-09' }));
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: '8200100014' }]));

    const dump = m.exportAllData();
    out.dumpKeys = Object.keys(dump).filter((k) => k.startsWith('erp_')).sort();
    out.settingsIsObject = dump.erp_settings && !Array.isArray(dump.erp_settings);
    out.priceListInSettings = !!(dump.erp_settings && dump.erp_settings.erp_price_list);
    out.priceHistoryInSettings = !!(dump.erp_settings && dump.erp_settings.erp_price_history);
    out.salesHistoryInSettings = !!(dump.erp_settings && dump.erp_settings.erp_sales_history);
    out.sapSelloutIsObject = dump.erp_sap_sellout && !Array.isArray(dump.erp_sap_sellout) && dump.erp_sap_sellout.rows.length === 1;
    out.noVirtualKeys = !('erp_price_list' in dump) && !('erp_price_history' in dump) && !('erp_sales_history' in dump);
    out.noForecastKey = !('erp_forecast_submitted' in dump);

    // 2) initStorage ما بيعملش صف فاضي لسيل أوت الساب
    localStorage.clear();
    m.initStorage();
    out.sapSelloutNotFaked = localStorage.getItem('erp_sap_sellout') === null;

    // 3) استعادة على بيانات فاضية: كل حاجة ترجع
    localStorage.clear();
    out.imported = m.importBackup(JSON.parse(JSON.stringify(dump)));
    out.afterPriceList = (JSON.parse(localStorage.getItem('erp_settings') || '{}').erp_price_list || {}).listDate || null;
    out.afterSapSellout = (JSON.parse(localStorage.getItem('erp_sap_sellout') || 'null') || {}).rows || null;
    out.afterCustomers = (JSON.parse(localStorage.getItem('erp_customers') || '[]')).length;

    // 4) استبدال مش دمج: جدول موجود عندي ومش في النسخة بيتشال
    localStorage.setItem('erp_checks', JSON.stringify([{ id: 'x', amount: 5 }]));
    m.importBackup(JSON.parse(JSON.stringify(dump)));
    out.merged = JSON.parse(localStorage.getItem('erp_checks') || '[]').length; // لازم يرجع زي النسخة (فاضي) مش يخلط

    // 5) فشل الكتابة (مساحة ممتلئة): ترجّع كل حاجة زي ما كانت وترمي خطأ
    const before = localStorage.getItem('erp_customers');
    const orig = Storage.prototype.setItem;
    let calls = 0;
    Storage.prototype.setItem = function (k, v) {
      calls++;
      if (k === 'erp_sap_sellout') throw new Error('QuotaExceededError');
      return orig.call(this, k, v);
    };
    let threw = false;
    try { m.importBackup(JSON.parse(JSON.stringify(dump))); } catch (e) { threw = true; }
    Storage.prototype.setItem = orig;
    out.atomicThrew = threw;
    out.atomicCustomersIntact = localStorage.getItem('erp_customers') === before;
    out.atomicNoPartialSap = localStorage.getItem('erp_sap_sellout') === null || !!JSON.parse(localStorage.getItem('erp_sap_sellout')).rows;

    // 6) نسخة غلط ما تتقبلش
    let bad = false;
    try { m.importBackup({ hello: 1 }); } catch (e) { bad = true; }
    out.rejectsJunk = bad;
    return out;
  });

  ok(res.settingsIsObject, 'erp_settings بيتصدّر ككائن');
  ok(res.priceListInSettings, 'قايمة الأسعار جوه erp_settings في النسخة');
  ok(res.priceHistoryInSettings, 'تاريخ الأسعار جوه erp_settings');
  ok(res.salesHistoryInSettings, 'تاريخ المبيعات جوه erp_settings');
  ok(res.sapSelloutIsObject, 'سيل أوت الساب بيتصدّر ككائن مش []');
  ok(res.noVirtualKeys, 'مفيش مفاتيح وهمية فاضية في النسخة');
  ok(res.noForecastKey, 'مفيش مفتاح توقعات غير مستخدم');
  ok(res.sapSelloutNotFaked, 'initStorage ما بيكتبش [] في سيل أوت الساب');
  ok(res.imported === true, 'الاستعادة رجعت true');
  ok(res.afterPriceList === '2026-12-01', 'قايمة الأسعار رجعت');
  ok(res.afterSapSellout && res.afterSapSellout.length === 1, 'سيل أوت الساب رجع');
  ok(res.afterCustomers === 1, 'العملاء رجعوا');
  ok(res.merged === 0, 'الاستعادة استبدال مش دمج (جدول مش في النسخة بيرجع فاضي)');
  ok(res.atomicThrew, 'فشل الكتابة بيرمي خطأ مش نجاح كاذب');
  ok(res.atomicCustomersIntact, 'بعد الفشل البيانات القديمة زي ما كانت');
  ok(res.rejectsJunk, 'ملف مش نسخة احتياطية بيترفض');

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
