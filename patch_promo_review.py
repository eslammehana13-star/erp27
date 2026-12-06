import io
p = 'promos.html'
s = io.open(p, encoding='utf-8').read()

# 1) استيراد بيانات العروض
old_imp = "import { esc, initStorage, importPromos, deletePromo, downloadBackup, applyPromoPrices, getListPriceInfo, isTradeDealer, getTradeDealers } from './erp-data-layer.js?v=fu9';"
new_imp = "import { esc, initStorage, importPromos, deletePromo, downloadBackup, applyPromoPrices, getListPriceInfo, isTradeDealer, getTradeDealers, getPromos } from './erp-data-layer.js?v=fu9';"
assert old_imp in s
s = s.replace(old_imp, new_imp, 1)

new_block = r'''function buildPromoReport() {
  const ym = $('prMonth').value;
  PROMO_REPORT = null;
  if (!PROMO_SAP || !ym) { $('prOut').innerHTML = '<p class="muted">اختار الشهر وارفع ملف الطلبيات — وبعدها كل تاجر هيبان في جدول واحد، وتفتح اللي تحبه تشوف موديلاته.</p>'; return; }
  const dEnd = monthEnd(ym);
  const promos = getPromos();
  // عرض ساري في شهر التقرير لنفس الكود بالظبط (مفيش قص ولا lowercase)
  const promoFor = (mat) => {
    const hits = promos.filter((x) => String(x.sku) === String(mat) && String(x.from) <= dEnd && (!x.to || String(x.to) >= dEnd));
    return hits.length ? hits.sort((a, b) => String(b.from).localeCompare(String(a.from)))[0] : null;
  };
  const dealers = new Map();
  let linesIn = 0, linesOther = 0;
  PROMO_SAP.orders.forEach((o) => {
    const d = isoDay(o.dt);
    if (!d || !d.startsWith(ym)) { linesOther++; return; }
    if (!dealers.has(o.acc)) dealers.set(o.acc, { name: o.name, mats: new Map() });
    const dd = dealers.get(o.acc);
    o.lines.forEach((l, mat) => {
      const x = dd.mats.get(mat) || { qty: 0, desc: l.desc };
      x.qty += l.qty; dd.mats.set(mat, x); linesIn++;
    });
  });
  const missing = [], fromOtherList = [];
  let totalAll = 0, piecesAll = 0;
  const perDealer = [...dealers.entries()].map(([acc, d]) => {
    let missN = 0, otherN = 0, promoVal = 0, promoPieces = 0, promoLines = 0;
    const items = [...d.mats.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([mat, x]) => {
      const info = getListPriceInfo(mat, dEnd);
      const price = info ? info.price : 0;
      if (!info) { missN++; missing.push({ acc, dealer: d.name, mat }); }
      else if (info.fallback) { otherN++; fromOtherList.push({ acc, dealer: d.name, mat, from: info.from }); }
      const pr = promoFor(mat);
      const pPrice = pr ? Number(pr.promo) || 0 : 0;
      const promo = pPrice > 0;
      const tot = Math.round(price * x.qty * 100) / 100;
      const ptot = promo ? Math.round(pPrice * x.qty * 100) / 100 : 0;
      if (promo) { promoLines++; promoVal += ptot; promoPieces += x.qty; }
      return { mat, qty: x.qty, price, tot, noList: !info, otherList: !!(info && info.fallback), from: info ? info.from : '', promo, pPrice, ptot, prFrom: pr ? String(pr.from) : '', prTo: pr ? String(pr.to || '') : '' };
    });
    const val = Math.round(items.reduce((a, i) => a + i.tot, 0) * 100) / 100;
    const pieces = items.reduce((a, i) => a + i.qty, 0);
    totalAll += val; piecesAll += pieces;
    return { acc, name: d.name, items, val, pieces, missN, otherN, promoVal: Math.round(promoVal * 100) / 100, promoPieces, promoLines };
  }).filter((d) => d.pieces > 0).sort((a, b) => b.val - a.val);   // التاجر اللي ماشتراش في الشهر مالوش صف
  PROMO_REPORT = {
    ym, perDealer, missing, fromOtherList, totalAll, piecesAll, linesIn, linesOther,
    promoVal: Math.round(perDealer.reduce((a, d) => a + d.promoVal, 0) * 100) / 100,
    promoLines: perDealer.reduce((a, d) => a + d.promoLines, 0),
    promoPieces: perDealer.reduce((a, d) => a + d.promoPieces, 0),
    promoDealers: perDealer.filter((d) => d.promoLines).length,
  };
  renderPromoReport();
}

function promoFlag(d) {
  if (d.promoLines && d.promoLines < d.items.length) return '<span class="badge up">برومو جزئي</span>';
  if (d.promoLines) return '<span class="badge act">برومو</span>';
  return '<span class="muted">من غير برومو</span>';
}

function renderPromoReport() {
  const r = PROMO_REPORT;
  if (!r) { $('prOut').innerHTML = ''; return; }
  const trade = getTradeDealers();
  const all = r.perDealer;
  const shown = PROMO_SHOW_ALL || !trade.length ? all : all.filter((d) => isTradeDealer(d.acc));
  r.shown = shown; r.tradeN = trade.length; r.hiddenN = all.length - shown.length;
  const warn = [];
  if (r.fromOtherList.length) warn.push(`<div class="note"><b>⚠ ${r.fromOtherList.length} سطر مسعّر من قايمة مش قايمة الشهر</b> — قايمة ${esc(r.ym)} نفسها مش مرفوعة، فالسعر جاي من أقرب قايمة معروفة. الأسطر دي متوسمة في التفاصيل، وسعرها مش سعر الشهر ده.</div>`);
  if (r.missing.length) warn.push(`<div class="note"><b>⚠ ${r.missing.length} سطر موديله مش في قايمة الأسعار</b> — السعر فاضي مش صفر: ${esc(r.missing.slice(0, 6).map((m) => m.mat).join('، '))}${r.missing.length > 6 ? '…' : ''}</div>`);
  const detail = (d) => `<tr class="pr-det"><td colspan="8">
      <table><thead><tr><th>Code</th><th>Quantity</th><th>List Price</th><th>سعر العرض</th><th>Total</th><th>المصدر</th><th>العرض ساري</th></tr></thead><tbody>
      ${d.items.map((i) => `<tr><td dir="ltr">${esc(i.mat)}</td><td class="num">${fmt(i.qty)}</td><td class="num">${i.noList ? '<span class="bad">مش في القايمة</span>' : f2(i.price)}</td><td class="num">${i.promo ? `<b>${f2(i.pPrice)}</b>` : '<span class="muted">—</span>'}</td><td class="num">${i.noList ? '—' : f2(i.tot)}</td><td>${i.noList ? 'مش في القايمة' : (i.otherList ? `قايمة تانية${i.from ? ' ' + esc(i.from) : ''}` : 'قايمة الشهر')}</td><td class="muted">${i.promo ? esc(i.prFrom) + ' ← ' + esc(i.prTo || 'مفتوح') : '—'}</td></tr>`).join('')}
      </tbody></table>
      <div class="muted" style="margin-top:4px">${d.promoLines ? `${d.promoLines} سطر برومو (${fmt(d.promoPieces)} قطعة) بقيمة عرض ${f2(d.promoVal)}.` : 'مفيش سطور بعرض ساري في الشهر ده للتاجر.'}</div>
    </td></tr>`;
  $('prOut').innerHTML = `
    <div class="kpis" style="margin-top:10px;">
      <div class="kpi"><div class="label">تجار ظاهرين</div><div class="value">${shown.length}</div></div>
      <div class="kpi"><div class="label">إجمالي الظاهرين</div><div class="value" style="font-size:16px">${f2(shown.reduce((a, d) => a + d.val, 0))}</div></div>
      <div class="kpi"><div class="label">عدد القطع</div><div class="value">${fmt(shown.reduce((a, d) => a + d.pieces, 0))}</div></div>
      <div class="kpi"><div class="label">تجار اشتروا برومو</div><div class="value">${r.promoDealers}</div></div>
      <div class="kpi"><div class="label">قيمة البرومو</div><div class="value" style="font-size:16px">${f2(r.promoVal)}</div></div>
    </div>
    <p class="muted" style="margin:6px 0 0">${PROMO_SHOW_ALL ? `بيعرض كل التجار في الملف (${all.length}) — مش التجارة بس.` : `${shown.length} من ${all.length} تاجر ظاهرين — التجارة بس${trade.length ? '' : ' (مفيش لستة تجار محفوظة، فكل التجار ظاهرين)'}`}${r.hiddenN ? ` · <a href="#" id="prToggle">${PROMO_SHOW_ALL ? 'رجّع التجارة بس' : 'اعرض الباقي'}</a>` : ''} · دوس على أي تاجر تشوف موديلاته.</p>
    ${warn.join('')}
    <table><thead><tr><th>التاجر</th><th>كود الحساب</th><th>موديلات</th><th>قطع</th><th>إجمالي القايمة</th><th>سطور برومو</th><th>قيمة البرومو</th><th>العلم</th></tr></thead><tbody>
    ${shown.map((d, i) => `<tr data-i="${i}" style="cursor:pointer;"><td><b>${esc(d.name)}</b></td><td class="num">${esc(d.acc)}</td><td class="num">${d.items.length}</td><td class="num">${fmt(d.pieces)}</td><td class="num">${f2(d.val)}</td><td class="num">${d.promoLines || '—'}</td><td class="num">${d.promoVal ? f2(d.promoVal) : '—'}</td><td>${promoFlag(d)}${d.missN ? ` <span class="bad">${d.missN} مش في القايمة</span>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="muted">مفيش مبيعات في الشهر ده</td></tr>'}
    </tbody></table>
    <div class="row" style="margin-top:10px;"><button type="button" id="prDl" ${all.length ? '' : 'disabled'}>⬇ نزّل الملف (xlsx)</button><span class="muted">شيت ملخص + شيت لكل تاجر، بنفس شكل الملف اللي بتستخدمه — كل تجار الملف، مش الظاهرين بس.</span></div>`;
  $('prOut').querySelectorAll('tbody tr[data-i]').forEach((tr) => tr.addEventListener('click', () => {
    const nx = tr.nextElementSibling;
    if (nx && nx.classList.contains('pr-det')) { nx.remove(); return; }
    const d = shown[Number(tr.dataset.i)];
    const wrap = document.createElement('tbody');
    wrap.innerHTML = detail(d);
    tr.after(wrap.firstElementChild);
  }));
  const dl = $('prDl'); if (dl) dl.addEventListener('click', downloadPromoReport);
  const tg = $('prToggle'); if (tg) tg.addEventListener('click', (ev) => { ev.preventDefault(); PROMO_SHOW_ALL = !PROMO_SHOW_ALL; renderPromoReport(); });
}

'''

i1 = s.index('function buildPromoReport() {')
i2 = s.index('// مصدر سعر كل موديل')
s = s[:i1] + new_block + s[i2:]
io.open(p, 'w', encoding='utf-8').write(s)
print('promos.html rewritten')
