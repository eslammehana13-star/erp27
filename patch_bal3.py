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
 # 1) التصفير بيمشي على نقطة البداية الفعلية، وبيضيف صف صفر للتجار اللي ليهم رصيد بداية
 ("""  customers.forEach((c) => {
    const bal = Math.round((balances.get(c.id) || 0) * 100) / 100;
    const ob = Number(c.openingBalance) || 0;
    if (Math.abs(ob) < 0.01 && Math.abs(bal) < 0.01) return; // مفيش حاجة تتصفّر
    const adj = Math.round((ob - bal) * 100) / 100;
    prev.push({ customerId: c.id, openingBalance: ob, openingBalanceDate: c.openingBalanceDate || null });
    updateRecord(STORAGE_KEYS.CUSTOMERS, c.id, { openingBalance: 0 });""",
  """  customers.forEach((c) => {
    const bal = Math.round((balances.get(c.id) || 0) * 100) / 100;
    const cardOb = Number(c.openingBalance) || 0;
    const ob = openingAmountOf(c);   // نقطة البداية الفعلية (رصيد بداية متاريخ لو موجود)
    if (Math.abs(ob) < 0.01 && Math.abs(bal) < 0.01) return; // مفيش حاجة تتصفّر
    const adj = Math.round((ob - bal) * 100) / 100;
    const e = getLatestBalanceEntry(c.id);
    prev.push({ customerId: c.id, openingBalance: cardOb, openingBalanceDate: c.openingBalanceDate || null, entry: e ? { amount: e.amount, date: e.date } : null });
    updateRecord(STORAGE_KEYS.CUSTOMERS, c.id, { openingBalance: 0 });
    // تاجر ليه رصيد بداية متاريخ: التصفير بيبقى صف صفر بتاريخ النهارده، وإلا الرصيد القديم كان هيفضل شغال
    if (e) addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: c.id, amount: 0, date: day, source: 'manual', note: 'تصفير قبل تحميل الأرصدة' });"""),

 # 2) التراجع بيرجّع نقطة البداية كمان (بصف جديد، مش بحذف)
 ("""  const changed = (info.prev || []).filter((p) => {
    const c = byId.get(p.customerId);
    if (!c) return true;
    const sameOpening = Math.abs((Number(c.openingBalance) || 0) - 0) < 0.004;
    const sameDate = (c.openingBalanceDate || null) === (p.openingBalanceDate || null);
    return !(sameOpening && sameDate);
  }).length;""",
  """  const changed = (info.prev || []).filter((p) => {
    const c = byId.get(p.customerId);
    if (!c) return true;
    const sameOpening = Math.abs((Number(c.openingBalance) || 0) - 0) < 0.004;
    const sameDate = (c.openingBalanceDate || null) === (p.openingBalanceDate || null);
    if (!(sameOpening && sameDate)) return true;
    if (p.entry) {
      const e = getLatestBalanceEntry(c.id);
      // لازم آخر صف يكون صف التصفير اللي إحنا ضفناه — لو اتضاف رصيد أحدث، التراجع هيدمّره
      if (!e || localDay(e.date) !== localDay(info.date) || Math.abs(Number(e.amount) || 0) > 0.004) return true;
    }
    return false;
  }).length;"""),
 ("""  (info.prev || []).forEach((p) => updateRecord(STORAGE_KEYS.CUSTOMERS, p.customerId, { openingBalance: p.openingBalance }));""",
  """  (info.prev || []).forEach((p) => {
    updateRecord(STORAGE_KEYS.CUSTOMERS, p.customerId, { openingBalance: p.openingBalance });
    if (p.entry) addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: p.customerId, amount: p.entry.amount, date: p.entry.date, source: 'manual', note: 'رجوع بعد التصفير' });
  });"""),

 # 3) تثبيت الأرصدة الافتتاحية = صف رصيد بداية كمان، عشان ما يبقاش التأثير صامت
 ("""    updateRecord(STORAGE_KEYS.CUSTOMERS, customer.id, { openingBalance: toNum(balance), openingBalanceDate: asOf || null });
    res.updated++;""",
  """    updateRecord(STORAGE_KEYS.CUSTOMERS, customer.id, { openingBalance: toNum(balance), openingBalanceDate: asOf || null });
    // نفس الرقم بيتسجل كرصيد بداية متاريخ، عشان يبقى هو نقطة البداية اللي البرنامج بيحسب منها
    const d0 = asOf ? localDay(asOf) : '';
    if (/^\\d{4}-\\d{2}-\\d{2}$/.test(d0)) addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: customer.id, amount: toNum(balance), date: d0, source: 'import', note: 'تثبيت أرصدة افتتاحية' });
    res.updated++;"""),
])
