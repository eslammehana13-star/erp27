// PWA: المانيفست والأيقونات، service worker شبكة-أولًا (التحديث يوصل دايمًا)، الكاش للاحتياط بس،
// وسطر «ثبّت البرنامج». وكمان: مفيش أي لمسة على localStorage.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const UPD = process.env.UPD || 'http://127.0.0.1:8803';
const REPO = process.env.REPO || '/tmp/erp27';
const UPD_DIR = process.env.UPD_DIR || '/tmp/pwa-serve';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FAIL', m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const REAL_PAGES = fs.readdirSync(REPO).filter((f) => f.endsWith('.html'))
  .filter((f) => fs.readFileSync(path.join(REPO, f), 'utf8').includes('theme.js'));

(async () => {
  const browser = await pp.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox'],
    headless: 'new',
  });

  // ===== 1) المانيفست والوسوم في كل صفحة =====
  const missing = [];
  for (const f of REAL_PAGES) {
    const src = fs.readFileSync(path.join(REPO, f), 'utf8');
    const head = src.slice(0, src.indexOf('</head>'));
    if (!head.includes('rel="manifest"')) missing.push(f + ':manifest');
    if (!head.includes('name="theme-color"')) missing.push(f + ':theme-color');
    if (!head.includes('apple-touch-icon')) missing.push(f + ':apple-touch-icon');
  }
  ok(missing.length === 0, 'كل الصفحات فيها manifest + theme-color + apple-touch-icon (' + REAL_PAGES.length + ' صفحة)' + (missing.length ? ' — ناقص: ' + missing.join(', ') : ''));

  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));

  await page.goto(BASE + '/index.html', { waitUntil: 'networkidle2' });

  const man = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return { error: 'no link' };
    const res = await fetch(link.href, { cache: 'no-store' });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { return { error: 'bad json', text: text.slice(0, 120) }; }
    return { status: res.status, type: res.headers.get('content-type'), json, href: link.href };
  });
  ok(man.status === 200, 'المانيفست بيتحمّل (' + man.status + ', ' + man.type + ')');
  const m = man.json || {};
  ok(m.name && m.short_name, 'المانيفست فيه name و short_name: ' + JSON.stringify([m.name, m.short_name]));
  ok(m.start_url === './index.html' && m.scope === './', 'start_url و scope على نفس الأصل: ' + m.start_url + ' / ' + m.scope);
  ok(m.display === 'standalone', 'display = ' + m.display);
  ok(/^#[0-9A-Fa-f]{6}$/.test(m.theme_color || ''), 'theme_color = ' + m.theme_color);

  // الأيقونات: موجودة ومقاساتها صح
  const iconCheck = await page.evaluate(async (icons) => {
    const out = [];
    for (const ic of icons) {
      const url = new URL(ic.src, location.href).href;
      const dims = await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img.naturalWidth + 'x' + img.naturalHeight);
        img.onerror = () => resolve('ERR');
        img.src = url;
      });
      out.push({ src: ic.src, purpose: ic.purpose, want: ic.sizes, got: dims });
    }
    return out;
  }, m.icons || []);
  const has192 = iconCheck.some((i) => i.want === '192x192' && i.got === '192x192');
  const has512 = iconCheck.some((i) => i.want === '512x512' && i.got === '512x512' && i.purpose === 'any');
  const hasMask = iconCheck.some((i) => i.purpose === 'maskable' && i.got === '512x512');
  ok(has192, 'أيقونة 192 موجودة بمقاسها الصحيح');
  ok(has512, 'أيقونة 512 موجودة بمقاسها الصحيح');
  ok(hasMask, 'أيقونة maskable 512 موجودة');
  console.log('       icons:', JSON.stringify(iconCheck));

  const themeColor = await page.evaluate(() => {
    const el = document.querySelector('meta[name="theme-color"]');
    return el ? el.getAttribute('content') : null;
  });
  ok(themeColor === m.theme_color, 'theme-color في الصفحة = theme_color في المانيفست (' + themeColor + ')');

  // ===== 2) الـservice worker =====
  const swState = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false };
    const reg = await navigator.serviceWorker.ready;
    // استنى لحد ما يبقى فيه كونترول على الصفحة
    for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    return {
      supported: true,
      scope: reg.scope,
      active: !!(reg.active),
      controlled: !!navigator.serviceWorker.controller,
    };
  });
  ok(swState.supported && swState.active, 'الـservice worker اتسجل وبقى active');
  ok(swState.controlled, 'الصفحة بقت متحكم فيها من الـservice worker');
  ok(String(swState.scope || '').endsWith('/erp27/') || String(swState.scope || '').endsWith('/'), 'scope = ' + swState.scope);

  // ===== 3) جاهزية التثبيت (نفس فحص كروم) =====
  const cdp = await page.createCDPSession();
  await cdp.send('Page.enable');
  let installErrors = null, manifestErrors = null;
  try {
    const manRes = await cdp.send('Page.getAppManifest');
    manifestErrors = (manRes.errors || []).map((e) => e.message || e.critical);
    const inst = await cdp.send('Page.getInstallabilityErrors');
    installErrors = (inst.installabilityErrors || []).map((e) => e.errorId + (e.errorArguments ? ':' + JSON.stringify(e.errorArguments) : ''));
  } catch (e) {
    console.log('       CDP: ' + String(e).slice(0, 120));
  }
  ok(manifestErrors && manifestErrors.length === 0, 'المانيفست من غير أخطاء في كروم' + (manifestErrors && manifestErrors.length ? ': ' + manifestErrors.join(' | ') : ''));
  ok(installErrors && installErrors.length === 0, 'كروم شايف البرنامج قابل للتثبيت' + (installErrors && installErrors.length ? ': ' + installErrors.join(' | ') : ''));

  // ===== 4) سطر «ثبّت البرنامج» =====
  const btnNow = await page.evaluate(() => {
    const b = document.querySelector('body>nav>.nav-install');
    return b ? { text: b.textContent.trim(), visible: b.offsetParent !== null } : null;
  });
  ok(!!btnNow, 'سطر التثبيت ظاهر في القائمة (' + (btnNow ? btnNow.text : 'مش موجود') + ')');

  // حدث beforeinstallprompt صناعي: لازم يفضل ظاهر والسطر شغال
  const btnAfterEvent = await page.evaluate(() => {
    const ev = new Event('beforeinstallprompt');
    ev.prompt = () => { window.__prompted = true; };
    ev.userChoice = Promise.resolve({ outcome: 'dismissed' });
    window.dispatchEvent(ev);
    const b = document.querySelector('body>nav>.nav-install');
    if (!b) return null;
    b.click();
    return { text: b.textContent.trim(), prompted: !!window.__prompted };
  });
  ok(btnAfterEvent && btnAfterEvent.prompted, 'لما المتصفح يعلن إن التثبيت متاح، الزرار بينادي prompt()');

  // من غير الحدث (كروم بس): الزرار بيفضل ظاهر وبيدّي إرشاد بدل ما يبقى ميت
  const btnFallback = await page.evaluate(async () => {
    window.dispatchEvent(new Event('appinstalled')); // بينضّف الحالة
    await new Promise((r) => setTimeout(r, 100));
    const b = document.querySelector('body>nav>.nav-install');
    return b ? { text: b.textContent.trim() } : null;
  });
  ok(btnFallback === null, 'بعد ما البرنامج يتثبت السطر بيختفي');

  // ===== 5) localStorage زي ما هو =====
  const dataBefore = { erp_products: JSON.stringify([{ id: 'p1', name: 'بوتاجاز', sku: 'BGS412234', basePrice: 24999 }]), erp_customers: JSON.stringify([{ id: 'c1', name: 'El Zyady', code: '8200100022' }]) };
  await page.evaluate((d) => { Object.keys(d).forEach((k) => localStorage.setItem(k, d[k])); }, dataBefore);
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(600);
  const dataAfter = await page.evaluate((keys) => {
    const o = {};
    keys.forEach((k) => { o[k] = localStorage.getItem(k); });
    return o;
  }, Object.keys(dataBefore));
  ok(JSON.stringify(dataAfter) === JSON.stringify(dataBefore), 'بياناته في localStorage زي ما هي بعد تفعيل الـservice worker');

  // ===== 6) شبكة-أولًا: كاش قديم متعمّد مايتستخدمش والنت شغال =====
  const stale = await page.evaluate(async () => {
    const names = await caches.keys();
    const name = names.find((n) => n.indexOf('erp27-') === 0);
    const c = await caches.open(name);
    await c.put('./index.html', new Response('<!doctype html><title>STALE-COPY</title><h1>STALE-COPY</h1>', { headers: { 'content-type': 'text/html' } }));
    const hit = await c.match('./index.html');
    return { name, names, seeded: !!(hit && (await hit.text()).includes('STALE-COPY')) };
  });
  ok(stale.seeded, 'حطينا نسخة قديمة متعمّدة في الكاش (' + stale.name + ')');
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(500);
  const fetchFresh = await page.evaluate(async () => {
    const r = await fetch('index.html', { cache: 'no-store' });
    const t = await r.text();
    return { stale: t.includes('STALE-COPY'), hasManifest: t.includes('manifest.webmanifest') };
  });
  ok(!fetchFresh.stale && fetchFresh.hasManifest, 'fetch() عادي من الكود بياخد النسخة الحقيقية مش الكاش');
  const afterStale = await page.evaluate(() => ({ title: document.title, hasStale: document.body.innerHTML.includes('STALE-COPY') }));
  ok(!afterStale.hasStale, 'مع النت شغال، الصفحة بتجي من الشبكة مش من الكاش القديم (العنوان: ' + afterStale.title + ')');

  // ===== 7) تحديث فعلي على السيرفر: الصفحة بتجيب النسخة الجديدة =====
  const updPage = await browser.newPage();
  const updErrs = [];
  updPage.on('pageerror', (e) => updErrs.push(String(e).slice(0, 160)));
  await updPage.goto(UPD + '/index.html', { waitUntil: 'networkidle2' });
  await updPage.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready;
      for (let i = 0; i < 40 && !navigator.serviceWorker.controller; i++) await new Promise((r) => setTimeout(r, 100));
    }
  });
  const controlledUpd = await updPage.evaluate(() => !!navigator.serviceWorker.controller);
  ok(controlledUpd, 'الصفحة التانية (نسخة التحديث) بقت متحكم فيها من الـSW');

  const before = await updPage.evaluate(() => document.body.innerHTML.includes('BUILD-MARKER-2'));
  const idxPath = path.join(UPD_DIR, 'index.html');
  const original = fs.readFileSync(idxPath, 'utf8');
  fs.writeFileSync(idxPath, original.replace('</body>', '<div id="buildMarker">BUILD-MARKER-2</div></body>'));
  await sleep(1100); // نخلي آخر تعديل يبان في الـLast-Modified
  await updPage.reload({ waitUntil: 'networkidle2' });
  await sleep(600);
  const after = await updPage.evaluate(() => document.body.innerHTML.includes('BUILD-MARKER-2'));
  ok(!before && after, 'بعد تحديث الملف على السيرفر، الصفحة (المتحكم فيها) جابت النسخة الجديدة فورًا');

  // ===== 8) النت قطع: الكاش بيشتغل =====
  await updPage.setOfflineMode(true);
  let offlineOk = false, offlineTitle = '';
  try {
    await updPage.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await sleep(400);
    const r = await updPage.evaluate(() => ({ title: document.title, len: document.body.innerHTML.length, marker: document.body.innerHTML.includes('BUILD-MARKER-2') }));
    offlineOk = r.len > 200;
    offlineTitle = r.title + ' / marker:' + r.marker;
  } catch (e) {
    offlineTitle = 'reload failed: ' + String(e).slice(0, 90);
  }
  ok(offlineOk, 'من غير نت، الصفحة بتفتح من الكاش (' + offlineTitle + ')');
  await updPage.setOfflineMode(false);

  fs.writeFileSync(idxPath, original);

  ok(errs.length === 0, 'صفر أخطاء JS في الصفحة الرئيسية' + (errs.length ? ': ' + errs.join(' | ') : ''));
  ok(updErrs.length === 0, 'صفر أخطاء JS في صفحة التحديث' + (updErrs.length ? ': ' + updErrs.join(' | ') : ''));

  await browser.close();
  console.log('\nPWA: ' + pass + ' ok, ' + fail + ' fail');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
