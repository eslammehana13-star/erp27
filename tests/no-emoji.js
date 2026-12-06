// يفشل لو أي إيموجي فضل ظاهر في أي صفحة، ويتأكد إن كل أيقونة ليها حجم فعلي
const pp = require('/tmp/pp/node_modules/puppeteer-core');
const BASE = process.env.BASE || 'http://127.0.0.1:8801';
const PAGES = ['index.html','invoices.html','customers.html','balances.html','visit.html','followups.html',
 'sap-accounts.html','dealer-stock.html','inventory.html','checks.html','promos.html','prices.html',
 'history.html','sap-orders.html','statement.html','sellout.html','backup.html','analysis.html',
 'price-protection.html','targets.html','dealer-targets.html','present.html','analytics.html',
 'manager.html','supply.html','dealer360.html','slow-models.html','reports.html'];

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{2139}\u{2049}\u{203C}\uFE0F\u{1F1E6}-\u{1F1FF}]/u;

(async () => {
  const b = await pp.launch({executablePath:'/usr/bin/google-chrome', args:['--no-sandbox'], headless:'new'});
  let fail = 0, rows = [];
  for (const pg of PAGES) {
    const p = await b.newPage();
    await p.setViewport({width:1400,height:1000,deviceScaleFactor:1});
    const errs = [];
    p.on('pageerror', e => errs.push(String(e).slice(0,160)));
    await p.goto(BASE + '/' + pg, {waitUntil:'networkidle2', timeout:45000});
    await new Promise(r=>setTimeout(r,1200));
    const r = await p.evaluate((EMOJI_SRC) => {
      const RE = new RegExp(EMOJI_SRC, 'u');
      const out = {ic:0, zero:0, badText:[], zeroSamples:[]};
      const ic = document.querySelectorAll('.ic-wrap');
      out.ic = ic.length;
      ic.forEach(el => {
        const vis = el.checkVisibility ? el.checkVisibility({checkOpacity:false, checkVisibilityCSS:true}) : (el.offsetParent !== null);
        if (!vis) return;
        const rc = el.getBoundingClientRect();
        if (rc.width < 4 || rc.height < 4) { out.zero++; if (out.zeroSamples.length<4) out.zeroSamples.push((el.parentNode&&el.parentNode.nodeName)+'|'+((el.parentNode&&el.parentNode.textContent)||'').trim().slice(0,30)); }
      });
      // أي نص ظاهر لسه فيه إيموجي
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(n){
          const t = n.nodeValue || '';
          if (!RE.test(t)) return NodeFilter.FILTER_REJECT;
          const par = n.parentNode;
          if (!par) return NodeFilter.FILTER_REJECT;
          const tag = par.nodeName.toUpperCase();
          if (/^(SCRIPT|STYLE|TEXTAREA|OPTION|TITLE)$/.test(tag)) return NodeFilter.FILTER_REJECT;
          const cs = getComputedStyle(par);
          if (cs.display === 'none' || cs.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      let n;
      while ((n = walker.nextNode())) { if (out.badText.length < 6) out.badText.push(n.nodeValue.trim().slice(0,60)); }
      return out;
    }, EMOJI.source);
    const ok = r.badText.length === 0 && r.zero === 0 && errs.length === 0;
    if (!ok) fail++;
    rows.push({pg, ic:r.ic, zeroIcons:r.zero, emojiLeft:r.badText, zeroSamples:r.zeroSamples, errs});
    await p.close();
  }
  await b.close();
  rows.forEach(r => {
    const st = (r.emojiLeft.length===0 && r.zeroIcons===0 && r.errs.length===0) ? 'PASS' : 'FAIL';
    console.log(st, r.pg.padEnd(22), 'icons:'+String(r.ic).padStart(3), r.zeroIcons? 'zeroSize:'+r.zeroIcons:'', r.emojiLeft.length? 'LEFT:'+JSON.stringify(r.emojiLeft):'', r.errs.length? 'ERR:'+JSON.stringify(r.errs):'');
  });
  console.log(fail === 0 ? 'ALL PASS ('+PAGES.length+' pages)' : 'FAILURES: '+fail);
  process.exit(fail ? 1 : 0);
})();
