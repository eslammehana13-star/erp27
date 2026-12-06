// مفيش إيموجي في أي حاجة بتتبعت من السيرفر: الصفحات (HTML) وملفات الجافاسكريبت.
// القياس على البايتات اللي بتيجي من الشبكة، مش على الـDOM بعد ما الجافاسكريبت يعدّل فيه.
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const fs = require('fs');
const path = require('path');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{2700}-\u{27BF}\u{2139}\u{2049}\u{203C}\uFE0F\u20E3\u{1F1E6}-\u{1F1FF}]/gu;
const ROOT = path.join(__dirname, '..');
const PAGES = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html')).sort();
const SCRIPTS = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js')).sort();
function countEmoji(text) { const m = text.match(EMOJI); return m ? m.filter((c) => c !== '\uFE0F' && c !== '\u20E3').length : 0; }
(async () => {
  let fail = 0, pass = 0;
  const rows = [];
  for (const f of [...PAGES, ...SCRIPTS]) {
    const res = await fetch(`${BASE}/${f}?cb=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) { console.log('FAIL fetch', f, res.status); fail++; continue; }
    const n = countEmoji(await res.text());
    rows.push({ f, n });
    if (n === 0) pass++; else fail++;
  }
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  const dom = [];
  for (const pg of PAGES) {
    const p = await b.newPage();
    await p.setViewport({ width: 1400, height: 1000 });
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
    await p.goto(`${BASE}/${pg}?cb=${Date.now()}`, { waitUntil: 'networkidle2', timeout: 45000 });
    await new Promise((r) => setTimeout(r, 900));
    const r = await p.evaluate((src) => {
      const RE = new RegExp(src, 'u');
      const bad = [];
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
          const t = n.nodeValue || '';
          if (!RE.test(t)) return NodeFilter.FILTER_REJECT;
          const tag = n.parentNode && n.parentNode.nodeName.toUpperCase();
          if (/^(SCRIPT|STYLE|OPTION|TITLE|TEXTAREA)$/.test(tag)) return NodeFilter.FILTER_REJECT;
          const cs = n.parentNode ? getComputedStyle(n.parentNode) : null;
          if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let n; while ((n = tw.nextNode()) && bad.length < 6) bad.push(n.nodeValue.trim().slice(0, 50));
      const leaked = (document.body.innerText.match(/class="ic"/g) || []).length;
      return { bad, leaked, unpainted: document.querySelectorAll('i.ic[data-ic]').length, icons: document.querySelectorAll('svg.ic, .ic-wrap svg, .nav-icon svg').length, title: document.title };
    }, EMOJI.source);
    const ok = r.bad.length === 0 && r.leaked === 0 && r.unpainted === 0 && errs.length === 0 && countEmoji(r.title) === 0;
    if (ok) pass++; else { fail++; console.log('FAIL dom', pg, JSON.stringify({ bad: r.bad, leaked: r.leaked, unpainted: r.unpainted, errs })); }
    dom.push({ pg, ...r, errs });
    await p.close();
  }
  await b.close();
  console.log('\n--- served bytes (emoji characters per file) ---');
  rows.forEach((x) => { if (x.n) console.log(`  ${x.f.padEnd(24)} ${x.n}`); });
  console.log(`  ${rows.length - rows.filter((x) => x.n).length}/${rows.length} files clean`);
  console.log(`--- DOM: ${dom.length} pages, ${dom.reduce((s, d) => s + d.icons, 0)} SVG icons painted, ${dom.reduce((s, d) => s + d.unpainted, 0)} unpainted placeholders`);
  console.log(`\nno-emoji: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
