// التابات: الضغط على تاب لازم يفتح البانل بتاعه ويقفل إخوته، ومايلمسش مجموعات تانية في نفس الصفحة،
// والضغط على تاجر في «كل التجار» لازم يفتح ملفه من غير خطأ JS.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };

const PAGES = ['customers.html', 'dealer-stock.html', 'prices.html', 'reports.html', 'manager.html', 'targets.html', 'targets-month.html', 'inventory.html', 'promos.html', 'sap-accounts.html', 'sellout.html', 'visit.html'];

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const p = await b.newPage();

  for (const page of PAGES) {
    const errs = [];
    p.removeAllListeners('pageerror');
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' });
    const groups = await p.evaluate(() => {
      const out = [];
      const seen = new Set();
      document.querySelectorAll('[data-tab],[data-htab],[data-ov]').forEach((btn) => {
        const bar = btn.closest('#tabs, #tabs_m, #sm_tabs, #hTabs, #ovTabs, .page-tabs');
        if (!bar || seen.has(bar)) return;
        seen.add(bar);
        const attr = btn.hasAttribute('data-htab') ? 'data-htab' : (btn.hasAttribute('data-ov') ? 'data-ov' : 'data-tab');
        out.push({ barId: bar.id || 'page-tabs', attr, ids: [...bar.querySelectorAll('[' + attr + ']')].map((x) => x.getAttribute(attr)) });
      });
      // تابات theme.js: أزرار .page-tab بتبدّل أقسام section[data-tab] جوه [data-tabbed]
      document.querySelectorAll('[data-tabbed]').forEach((box) => {
        const secs = [...box.children].filter((el) => el.tagName === 'SECTION' && el.dataset.tab);
        if (secs.length < 2) return;
        out.push({ barId: 'page-tabs', attr: 'page-tab', ids: secs.map((s2) => s2.id || ''), index: true });
      });
      return out;
    });
    let bad = 0;
    for (const g of groups) {
      if (g.ids.length < 2) continue;
      for (let i = 0; i < g.ids.length; i++) {
        const id = g.ids[i];
        if (g.index) {
          const r = await p.evaluate(({ i, ids }) => {
            const btns = [...document.querySelectorAll('.page-tabs .page-tab')];
            if (!btns[i]) return { err: 'no page-tab' };
            btns[i].click();
            const target = document.getElementById(ids[i]);
            const visible = target ? getComputedStyle(target).display !== 'none' : null;
            const othersHidden = ids.filter((x, k) => k !== i).every((x) => { const el = document.getElementById(x); return !el || getComputedStyle(el).display === 'none'; });
            return { visible, othersHidden };
          }, { i, ids: g.ids });
          if (r.err || r.visible === false || r.othersHidden === false) { bad++; console.log('   -', g.barId, id, JSON.stringify(r)); }
          continue;
        }
        const r = await p.evaluate(({ id, attr, ids }) => {
          const sel = '[' + attr + '="' + id + '"]';
          const btn = document.querySelector(sel);
          if (!btn) return { err: 'no button' };
          // لقطة لحالة البانلات برّه المجموعة دي
          const outside = {};
          document.querySelectorAll('.panel').forEach((p2) => { if (!ids.includes(p2.id)) outside[p2.id] = getComputedStyle(p2).display + '|' + p2.className; });
          btn.click();
          const target = document.getElementById(id);
          const shown = target ? (getComputedStyle(target).display !== 'none' && (target.classList.contains('on') || !document.querySelector('.panel.on') || target.classList.contains('on'))) : null;
          const visible = target ? getComputedStyle(target).display !== 'none' : null;
          const siblingsHidden = ids.filter((x) => x !== id).every((x) => {
            const el = document.getElementById(x);
            return !el || getComputedStyle(el).display === 'none' || !el.classList.contains('on');
          });
          const outsideIntact = Object.keys(outside).every((k) => { const el = document.getElementById(k); return !el || (getComputedStyle(el).display + '|' + el.className) === outside[k]; });
          return { visible, siblingsHidden, outsideIntact };
        }, { id, attr: g.attr, ids: g.ids });
        if (r.err || r.visible === false || !r.siblingsHidden || !r.outsideIntact) { bad++; console.log('   -', g.barId, id, JSON.stringify(r)); }
      }
    }
    ok(bad === 0 && errs.length === 0, `${page}: ${groups.reduce((n, g) => n + g.ids.length, 0)} تاب اتضغطوا صح${errs.length ? ' | أخطاء: ' + errs.join('; ') : ''}`);
  }

  // سيل أوت: tabCust / tabTotal بيبدّلوا العرضين
  {
    const errs = [];
    p.removeAllListeners('pageerror');
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(BASE + '/sellout.html', { waitUntil: 'networkidle2' });
    const r = await p.evaluate(async () => {
      const a = document.getElementById('tabCust'), b2 = document.getElementById('tabTotal');
      if (!a || !b2) return { skip: true };
      const vis = (id) => { const el = document.getElementById(id); return el ? !el.classList.contains('hide') : null; };
      a.click(); await new Promise((x) => setTimeout(x, 120));
      const first = { cust: vis('viewCust'), total: vis('viewTotal'), onA: a.classList.contains('on'), onB: b2.classList.contains('on') };
      b2.click(); await new Promise((x) => setTimeout(x, 120));
      const second = { cust: vis('viewCust'), total: vis('viewTotal'), onA: a.classList.contains('on'), onB: b2.classList.contains('on') };
      return { first, second };
    });
    ok(!r.skip && r.first.cust && !r.first.total && r.first.onA && !r.first.onB && !r.second.cust && r.second.total && !r.second.onA && r.second.onB && errs.length === 0,
      `sellout.html: زرارين العرض بيبدّلوا صح${errs.length ? ' | أخطاء: ' + errs.join('; ') : ''}`);
  }

  // الضغط على تاجر في «كل التجار» في لوحة المدير والتارجت
  for (const page of ['manager.html', 'targets.html']) {
    const errs = [];
    p.removeAllListeners('pageerror');
    p.on('pageerror', (e) => errs.push(String(e)));
    await p.goto(BASE + '/' + page, { waitUntil: 'networkidle2' });
    const r = await p.evaluate(async () => {
      localStorage.setItem('erp_customers', JSON.stringify([{ id: 'c_test', name: 'تاجر اختبار', code: '8200100014' }]));
      return true;
    });
    await p.reload({ waitUntil: 'networkidle2' });
    const res = await p.evaluate(() => {
      const rows = [...document.querySelectorAll('tr[data-id]')];
      if (!rows.length) return { noRows: true };
      rows[0].click();
      const view = document.getElementById('t_view') || document.querySelector('.panel.on');
      return { noRows: false, viewVisible: view ? getComputedStyle(view).display !== 'none' : null, viewId: view ? view.id : null };
    });
    ok(!res.noRows ? (res.viewVisible === true && errs.length === 0) : true, `${page}: الضغط على تاجر بيفتح ملفه${errs.length ? ' | أخطاء: ' + errs.join('; ') : ''}`);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
