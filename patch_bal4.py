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
 ("""    const adj = Math.round((ob - bal) * 100) / 100;
    const e = getLatestBalanceEntry(c.id);
    prev.push({ customerId: c.id, openingBalance: cardOb, openingBalanceDate: c.openingBalanceDate || null, entry: e ? { amount: e.amount, date: e.date } : null });
    updateRecord(STORAGE_KEYS.CUSTOMERS, c.id, { openingBalance: 0 });
    // تاجر ليه رصيد بداية متاريخ: التصفير بيبقى صف صفر بتاريخ النهارده، وإلا الرصيد القديم كان هيفضل شغال
    if (e) addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: c.id, amount: 0, date: day, source: 'manual', note: 'تصفير قبل تحميل الأرصدة' });
    // قيد بمبلغ صفر مالوش لازمة — الافتتاحي لوحده كفاية
    if (Math.abs(adj) >= 0.01) addRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, {
      customerId: c.id, date: day, docType: 'تصفير مديونيات قبل تحميل الأرصدة',
      amount: adj, note: 'قيد تصفير — الفواتير والسندات زي ما هي',
      docNumber: `SOA-OPEN-ZERO-${batchId}`, zeroResetBatch: batchId,
    });""",
  """    const adj = Math.round((ob - bal) * 100) / 100;
    const e = getLatestBalanceEntry(c.id);
    prev.push({ customerId: c.id, openingBalance: cardOb, openingBalanceDate: c.openingBalanceDate || null, entry: e ? { amount: e.amount, date: e.date } : null });
    updateRecord(STORAGE_KEYS.CUSTOMERS, c.id, { openingBalance: 0 });
    if (e) {
      // تاجر ليه رصيد بداية متاريخ: التصفير بيبقى صف صفر بتاريخ النهارده (بيتشال مع التراجع)، ومش محتاج قيد تسوية
      addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: c.id, amount: 0, date: day, source: 'manual', note: 'تصفير قبل تحميل الأرصدة', zeroResetBatch: batchId });
    } else if (Math.abs(adj) >= 0.01) {
      // قيد بمبلغ صفر مالوش لازمة — الافتتاحي لوحده كفاية
      addRecord(STORAGE_KEYS.LEDGER_ADJUSTMENTS, {
        customerId: c.id, date: day, docType: 'تصفير مديونيات قبل تحميل الأرصدة',
        amount: adj, note: 'قيد تصفير — الفواتير والسندات زي ما هي',
        docNumber: `SOA-OPEN-ZERO-${batchId}`, zeroResetBatch: batchId,
      });
    }"""),

 ("""    if (p.entry) {
      const e = getLatestBalanceEntry(c.id);
      // لازم آخر صف يكون صف التصفير اللي إحنا ضفناه — لو اتضاف رصيد أحدث، التراجع هيدمّره
      if (!e || localDay(e.date) !== localDay(info.date) || Math.abs(Number(e.amount) || 0) > 0.004) return true;
    }""",
  """    if (p.entry) {
      const e = getLatestBalanceEntry(c.id);
      // لازم آخر صف يكون صف التصفير اللي إحنا ضفناه — لو اتضاف رصيد أحدث، التراجع هيدمّره
      if (!e || e.zeroResetBatch !== info.batchId) return true;
    }"""),

 ("""  const all = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS);
  const keep = all.filter((a) => a.zeroResetBatch !== info.batchId);
  saveAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS, keep);
  (info.prev || []).forEach((p) => {
    updateRecord(STORAGE_KEYS.CUSTOMERS, p.customerId, { openingBalance: p.openingBalance });
    if (p.entry) addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: p.customerId, amount: p.entry.amount, date: p.entry.date, source: 'manual', note: 'رجوع بعد التصفير' });
  });""",
  """  const all = getAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS);
  const keep = all.filter((a) => a.zeroResetBatch !== info.batchId);
  saveAll(STORAGE_KEYS.LEDGER_ADJUSTMENTS, keep);
  // صفوف التصفير اللي اتضافت على أرصدة البداية بتتشال هي كمان، فيرجع آخر صف حقيقي هو نقطة البداية
  const be = getAll(STORAGE_KEYS.BALANCE_ENTRIES);
  const beKeep = be.filter((e) => e.zeroResetBatch !== info.batchId);
  const beRemoved = be.length - beKeep.length;
  if (beRemoved) saveAll(STORAGE_KEYS.BALANCE_ENTRIES, beKeep);
  (info.prev || []).forEach((p) => updateRecord(STORAGE_KEYS.CUSTOMERS, p.customerId, { openingBalance: p.openingBalance }));"""),

 ("  return { restored: (info.prev || []).length, removed: all.length - keep.length };",
  "  return { restored: (info.prev || []).length, removed: all.length - keep.length, balanceRowsRemoved: beRemoved };"),
])
