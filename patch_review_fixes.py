import io
def rd(p): return io.open(p, encoding='utf-8').read()
def wr(p, s): io.open(p, 'w', encoding='utf-8').write(s)
def rep(path, pairs):
    s = rd(path); n = 0
    for i, (a, b) in enumerate(pairs):
        if a not in s:
            print('%s #%d MISS' % (path, i)); continue
        s = s.replace(a, b, 1); n += 1
    wr(path, s); print('%s: %d/%d applied' % (path, n, len(pairs)))

rep('erp-data-layer.js', [
 # 1) حارس القايمة الأقدم + تحذيره في المعاينة
 ("""  const sizeRatio = prevModels.length ? Math.round((currentCount / prevModels.length) * 1000) / 10 : null;""",
  """  const sizeRatio = prevModels.length ? Math.round((currentCount / prevModels.length) * 1000) / 10 : null;
  // حارس التاريخ: قايمة تاريخها أقدم من المسجّلة (رفع ملف شهر فات بالغلط) بترجّع الأسعار لورا
  const prevDate = info ? String(info.listDate || '') : '';
  const olderThanPrev = !!(prevDate && listDate && localDay(listDate) < localDay(prevDate));
  const dateWarning = olderThanPrev
    ? `تاريخ القايمة دي ${localDay(listDate)}، والمسجّل عندك ${localDay(prevDate)} — دي قايمة أقدم. تطبيقها هيرجّع الأسعار وتاريخ القايمة لورا، فالتطبيق مرفوض.` : '';"""),
 ("  return { added, changes, unchanged, gone, discMatched, discNew, currentCount, total: list.length, hasPrev: !!info, prevDate: info ? info.listDate : '', sizeWarning, sizeRatio, sizeGuardPct: SIZE_GUARD_PCT };",
  "  return { added, changes, unchanged, gone, discMatched, discNew, currentCount, total: list.length, hasPrev: !!info, prevDate: info ? info.listDate : '', sizeWarning, sizeRatio, sizeGuardPct: SIZE_GUARD_PCT, olderThanPrev, dateWarning };"),

 # 2) التطبيق بيرفض القايمة الأقدم
 ("""  const list = (entries || []).filter((e) => e && String(e.model || '').trim() && Number(e.price) > 0);
  const date = localDay(listDate) || localToday();""",
  """  const list = (entries || []).filter((e) => e && String(e.model || '').trim() && Number(e.price) > 0);
  const date = localDay(listDate) || localToday();
  const prevInfo = getPriceListInfo();
  const prevListDate = prevInfo ? localDay(prevInfo.listDate) : '';
  if (listDate && prevListDate && date < prevListDate) {
    throw new Error(`تاريخ القايمة دي (${date}) أقدم من القايمة المسجّلة (${prevListDate}). التطبيق مرفوض — لو ده ملف شهر فات بالغلط، متطبّقهوش.`);
  }"""),

 # 3) حارس المساحة على إجمالي localStorage
 ("const HISTORY_SAFE_BYTES = 3 * 1024 * 1024;   // سقف آمن من أصل ~5 ميجا",
  "const HISTORY_SAFE_BYTES = 4 * 1024 * 1024;   // سقف آمن لإجمالي تخزين البرنامج من أصل ~5 ميجا (مش للتاريخ لوحده)"),
 ("""  if (projected > safeBytes) {
    const err = new Error(`الملف كبير على المساحة: هيكبّر التخزين لـ${Math.round(projected / 1024)} كيلو، والسقف الآمن ${Math.round(safeBytes / 1024)} كيلو. البيانات القديمة زي ما هي.`);""",
  """  if (projected > safeBytes) {
    const err = new Error(`الملف كبير على المساحة: إجمالي تخزين البرنامج هيبقى ${Math.round(projected / 1024)} كيلو (التاريخ لوحده ${Math.round(size / 1024)} كيلو)، والسقف الآمن ${Math.round(safeBytes / 1024)} كيلو لإجمالي الـlocalStorage. البيانات القديمة زي ما هي.`);"""),
])

# 4) تحذير التاريخ في صفحة الأسعار
rep('prices.html', [
 ("""      ${pv.sizeWarning ? `<div class="box"><b>⚠ القايمة الجديدة أقل من حد الحماية (70% من اللي قبلها)</b>""",
  """      ${pv.dateWarning ? `<div class="box bad"><b>⚠ ${esc(pv.dateWarning)}</b></div>` : ''}
      ${pv.sizeWarning ? `<div class="box"><b>⚠ القايمة الجديدة أقل من حد الحماية (70% من اللي قبلها)</b>"""),
])

# 5) وسم النسبة المستنتجة في مطابقة الساب
rep('sap-orders.html', [
 ("النسبة دي محسوبة من أسعار القايمة السارية في تاريخ كل أوردر. هي للمقارنة بس — إنت اللي بتكتب نسبة الخصم في كارت العميل، والزرار تحت مش بيشتغل غير لما تضغطه.",
  "النسبة دي <b>مستنتجة — ممكن تكون برومو مش خصم</b>، لأنها محسوبة من أسعار القايمة السارية في تاريخ كل أوردر: تاجر مشترياته أغلبها عروض هيطلع له خصم وهمي. هي للمقارنة بس — إنت اللي بتكتب نسبة الخصم في كارت العميل، والزرار تحت مش بيشتغل غير لما تضغطه."),
])

# 6) مصدر التوقع في التصدير
rep('history.html', [
 ("""    const sub = Number(submitted[code + '|' + ym]) || 0;
    return { code, name, prevSame, runAvg, sub };""",
  """    const sub = Number(submitted[code + '|' + ym]) || 0;
    // مصدر التوقع: نفس الشهر سنة فاتت × نمو السنة / معدل آخر 3 شهور / بيانات غير كافية / مفيش تاريخ
    const gYear = (h.months || []).length ? Number(String((h.months || []).slice().sort().slice(-1)[0]).slice(0, 4)) : y;
    const gCurMonths = (h.months || []).filter((x) => x.startsWith(String(gYear)) && x !== pM);
    const curSum = gCurMonths.reduce((a, x) => a + dealerMonthVal(h, code, x), 0);
    const prevSum = gCurMonths.reduce((a, x) => a + dealerMonthVal(h, code, (gYear - 1) + x.slice(4)), 0);
    const growth = prevSum > 0 ? curSum / prevSum : null;
    const runHave = rm.filter((x) => dealerMonthVal(h, code, x) > 0).length;
    let src = '';
    if (prevSame > 0 && growth !== null) src = 'نفس الشهر × نمو السنة';
    else if (runAvg > 0 && runHave < 3) src = `بيانات غير كافية — ${runHave} شهر مكتمل من 3`;
    else if (runAvg > 0) src = 'معدل آخر 3 شهور';
    else if (prevSame > 0) src = 'نفس الشهر (مفيش نمو محسوب)';
    else src = 'مفيش تاريخ مبيعات';
    return { code, name, prevSame, runAvg, sub, src };"""),
 ("  const out = [['التاجر', 'كود الحساب', 'نفس الشهر السنة اللي فاتت', 'معدل آخر 3 شهور', 'الرقم المقدم'], ...rows.map((r) => [r.name, r.code, Math.round(r.prevSame), Math.round(r.runAvg), r.sub]), ['الإجمالي', '', Math.round(rows.reduce((a, r) => a + r.prevSame, 0)), Math.round(rows.reduce((a, r) => a + r.runAvg, 0)), rows.reduce((a, r) => a + r.sub, 0)]];",
  "  const out = [['التاجر', 'كود الحساب', 'نفس الشهر السنة اللي فاتت', 'معدل آخر 3 شهور', 'الرقم المقدم', 'أساس التوقع'], ...rows.map((r) => [r.name, r.code, Math.round(r.prevSame), Math.round(r.runAvg), r.sub, r.src]), ['الإجمالي', '', Math.round(rows.reduce((a, r) => a + r.prevSame, 0)), Math.round(rows.reduce((a, r) => a + r.runAvg, 0)), rows.reduce((a, r) => a + r.sub, 0), '']];"),
 ("  const blob = buildXlsxMulti([{ name: 'توقع ' + ym, rows: out, moneyCols: [2, 3, 4], widths: [34, 14, 22, 20, 16], totalRow: out.length - 1 }]);",
  "  const blob = buildXlsxMulti([{ name: 'توقع ' + ym, rows: out, moneyCols: [2, 3, 4], widths: [34, 14, 22, 20, 16, 30], totalRow: out.length - 1 }]);"),
])
