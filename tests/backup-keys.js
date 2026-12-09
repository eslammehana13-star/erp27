// النسخة الاحتياطية: كل مفاتيح البيانات لازم تكون داخلة فيها (كان erp_sap_sellout وقايمة الأسعار وتاريخ المبيعات بره)
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();
  await p.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });
  const res = await p.evaluate(async () => {
    localStorage.clear();
    localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c1', name: 'تاجر', code: '8200100014' }]));
    localStorage.setItem('erp_sap_sellout', JSON.stringify({ rows: [{ cc: '8200100014', code: 'AAA1', qty: 5 }], importedAt: '2026-12-09' }));
    localStorage.setItem('erp_price_list', JSON.stringify({ listDate: '2026-12-01', models: [{ code: 'AAA1', price: 12999 }] }));
    localStorage.setItem('erp_sales_history', JSON.stringify({ dealerMonth: { '8200100014|2026-11': 10 }, importedAt: '2026-12-01' }));
    localStorage.setItem('erp_forecast_submitted', JSON.stringify({ 'AAA1|2026-12': 40 }));
    const m = await import('./erp-data-layer.js?cb=' + Math.random());
    m.initStorage();
    const out = {};
    out.emptyObjectKeysCreated = ['erp_price_list_x'].concat([]).length && false; // placeholder
    out.sapSelloutExported = null;
    const dump = m.exportAllData();
    out.keysInDump = Object.keys(dump).filter((k) => k.startsWith('erp_')).sort();
    out.sapSellout = dump['erp_sap_sellout'];
    out.priceList = dump['erp_price_list'];
    out.salesHistory = dump['erp_sales_history'];
    out.forecast = dump['erp_forecast_submitted'];
    // استعادة على بيانات فاضية
    localStorage.clear();
    window.confirm = () => true;
    const done = m.importBackup(JSON.parse(JSON.stringify(dump)));
    out.imported = done;
    out.afterSapSellout = JSON.parse(localStorage.getItem('erp_sap_sellout') || 'null');
    out.afterPriceList = JSON.parse(localStorage.getItem('erp_price_list') || 'null');
    out.afterSalesHistory = JSON.parse(localStorage.getItem('erp_sales_history') || 'null');
    out.afterForecast = JSON.parse(localStorage.getItem('erp_forecast_submitted') || 'null');
    // مفاتيح مش موجودة مايتعملش لها صفوف فاضية
    localStorage.clear();
    m.initStorage();
    out.createdKeys = Object.keys(localStorage).filter((k) => k.startsWith('erp_')).sort();
    return out;
  });
  ok(res.keysInDump.includes('erp_sap_sellout'), 'سيل أوت الساب داخل في النسخة الاحتياطية');
  ok(res.keysInDump.includes('erp_price_list') && res.keysInDump.includes('erp_price_history'), 'قايمة الأسعار وتاريخ الأسعار داخلين');
  ok(res.keysInDump.includes('erp_sales_history'), 'تاريخ المبيعات داخل');
  ok(res.keysInDump.includes('erp_forecast_submitted'), 'التوقعات داخلّة');
  ok(res.sapSellout && res.sapSellout.rows && res.sapSellout.rows.length === 1, 'سيل أوت الساب بيتصدّر بمحتواه مش فاضي');
  ok(res.priceList && res.priceList.models && res.priceList.models.length === 1, 'قايمة الأسعار بتتصدّر بمحتواها');
  ok(res.imported === true, 'الاستعادة اتنفذت');
  ok(res.afterSapSellout && res.afterSapSellout.rows.length === 1, 'سيل أوت الساب رجع بعد الاستعادة');
  ok(res.afterPriceList && res.afterPriceList.listDate === '2026-12-01', 'قايمة الأسعار رجعت بعد الاستعادة');
  ok(res.afterSalesHistory && res.afterSalesHistory.importedAt === '2026-12-01', 'تاريخ المبيعات رجع بعد الاستعادة');
  ok(res.afterForecast && res.afterForecast['AAA1|2026-12'] === 40, 'التوقعات رجعت بعد الاستعادة');
  ok(!res.createdKeys.includes('erp_price_list') && !res.createdKeys.includes('erp_sales_history'), 'مفيش صفوف فاضية بتتعمل لمفاتيح القوايم/التاريخ: ' + res.createdKeys.join(','));
  ok(!res.createdKeys.includes('erp_sales_reps') && !res.createdKeys.includes('erp_targets'), 'الجدولين الفاضيين REPS/TARGETS اتشالوا');
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
