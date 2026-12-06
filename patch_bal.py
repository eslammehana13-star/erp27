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
 # 1) مفتاح التخزين
 ("  LEDGER_ADJUSTMENTS: 'erp_ledger_adjustments',",
  "  LEDGER_ADJUSTMENTS: 'erp_ledger_adjustments',\n  BALANCE_ENTRIES: 'erp_balance_entries', // أرصدة البداية المتاريخة لكل تاجر (صفوف بتتضاف ومش بتتعدل)"),

 # 2) openDay يقرا من نقطة البداية الفعلية
 ("function openDay(c) { return c && c.openingBalanceDate ? localDay(c.openingBalanceDate) : ''; }",
  "function openDay(c) { const d = openingDateOf(c); return d ? localDay(d) : ''; }"),

 # 3) نقطة البداية + صفوف الأرصدة
 ("""/** تاريخ احتساب عمر الرصيد الافتتاحي: التاريخ المحدد له لو موجود، وإلا تاريخ إنشاء العميل */
function openingDateOf(customer) {
  return customer.openingBalanceDate || customer.createdAt;
}""",
  """/**
 * أرصدة البداية المتاريخة: كل صف = تاجر + مبلغ + تاريخ.
 * الصفوف بتتضاف بس — مفيش تعديل ولا حذف. التصحيح صف جديد لنفس التاجر،
 * وآخر صف (الأحدث تاريخ) هو نقطة بداية التاجر، والصفوف اللي قبله بتفضل في السجل متوسمة «متجاوَز».
 */
let _balCache = { raw: null, entries: [], latest: new Map() };
function balanceEntriesAll() {
  let raw = '';
  try { raw = localStorage.getItem(STORAGE_KEYS.BALANCE_ENTRIES) || ''; } catch (e) { raw = ''; }
  if (_balCache.raw === raw) return _balCache;
  const list = getAll(STORAGE_KEYS.BALANCE_ENTRIES).filter((e) => e && e.customerId && e.date);
  list.sort((a, b) => {
    const da = localDay(a.date), db = localDay(b.date);
    if (da !== db) return da < db ? -1 : 1;
    return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
  });
  const latest = new Map();
  list.forEach((e) => latest.set(e.customerId, e));
  _balCache = { raw, entries: list, latest };
  return _balCache;
}
/** صفوف رصيد البداية لتاجر، من الأقدم للأحدث */
function getBalanceEntries(customerId) { return balanceEntriesAll().entries.filter((e) => e.customerId === customerId); }
/** آخر صف رصيد بداية لتاجر = نقطة بدايته الحالية (أو null لو لسه مفيش) */
function getLatestBalanceEntry(customerId) { return balanceEntriesAll().latest.get(customerId) || null; }

/** المبلغ اللي التاجر بيبدأ منه: آخر صف رصيد بداية، وإلا الرصيد الافتتاحي القديم في كارت العميل */
function openingAmountOf(customer) {
  if (!customer) return 0;
  const e = getLatestBalanceEntry(customer.id);
  return e ? Number(e.amount) || 0 : (Number(customer.openingBalance) || 0);
}
/** تاريخ احتساب عمر الرصيد: تاريخ آخر صف رصيد بداية، وإلا التاريخ المحدد في الكارت، وإلا تاريخ الإنشاء */
function openingDateOf(customer) {
  if (!customer) return '';
  const e = getLatestBalanceEntry(customer.id);
  return e ? e.date : (customer.openingBalanceDate || customer.createdAt);
}

/** إضافة رصيد بداية — صف جديد دايمًا، والتاريخ هو اللي بيحدد منين نبدأ نحسب */
function addBalanceEntry({ customerId, amount, date, source = 'manual', note = '' }) {
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) throw new Error('التاجر مش موجود');
  const amt = Number(amount);
  if (!Number.isFinite(amt)) throw new Error('اكتب الرصيد');
  const d = localDay(date);
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(d)) throw new Error('اكتب تاريخ الرصيد');
  const rec = addRecord(STORAGE_KEYS.BALANCE_ENTRIES, {
    customerId, amount: Math.round(amt * 100) / 100, date: d,
    source: source === 'import' ? 'import' : 'manual', note: String(note || '').slice(0, 200),
  });
  if (!rec) throw new Error('الحفظ فشل (مساحة ممتلئة؟) — مفيش حاجة اتغيرت');
  logAudit('', 'رصيد بداية جديد', `${c.name} (${c.code || c.id}): ${Math.round(amt * 100) / 100} بتاريخ ${d}${note ? ' — ' + note : ''}`);
  return rec;
}

/** كل التجار: نقطة البداية، تاريخها، الرصيد الحالي، والمبيعات بعد نقطة البداية — دفعة واحدة */
function getBalanceOverview() {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const cMap = new Map(customers.map((c) => [c.id, c]));
  const sales = new Map();
  getAll(STORAGE_KEYS.SALES_ORDERS).forEach((o) => {
    const c = cMap.get(o.customerId);
    if (!c || o.voided || !afterOpen(c, o.date)) return;
    sales.set(c.id, (sales.get(c.id) || 0) + (Number(o.total) || 0));
  });
  const bal = getAllCustomerBalances();
  const latest = balanceEntriesAll().latest;
  return customers.map((c) => {
    const e = latest.get(c.id) || null;
    return {
      id: c.id, name: c.name, code: c.code || '', payType: customerPayType(c),
      amount: openingAmountOf(c), date: localDay(openingDateOf(c)), fromEntry: !!e,
      source: e ? e.source : 'card', note: e ? e.note : '', enteredAt: e ? e.createdAt : '',
      salesSince: Math.round((sales.get(c.id) || 0) * 100) / 100,
      balance: Math.round((bal[c.id] || 0) * 100) / 100,
    };
  });
}

/** سجل أرصدة تاجر: الأحدث الأول، وكل صف قديم متوسم «متجاوَز» */
function getBalanceHistory(customerId) {
  return getBalanceEntries(customerId).slice().reverse().map((e, i) => ({ ...e, superseded: i > 0 }));
}

/** استيراد أرصدة بداية بالجملة: [{ code | name, amount, date }] */
function importBalanceEntries(rows, { source = 'import' } = {}) {
  const customers = getAll(STORAGE_KEYS.CUSTOMERS);
  const byCode = new Map(customers.filter((c) => String(c.code || '').trim()).map((c) => [String(c.code).trim(), c]));
  const byName = new Map(customers.filter((c) => String(c.name || '').trim()).map((c) => [String(c.name).trim(), c]));
  const out = { added: 0, dealers: 0, skipped: [] };
  const seen = new Set();
  (rows || []).forEach((r) => {
    const code = String(r.code || '').trim();
    const c = code ? byCode.get(code) : byName.get(String(r.name || '').trim());
    const amt = Number(r.amount), d = localDay(r.date);
    if (!c) { out.skipped.push({ row: r, why: 'تاجر مش موجود' }); return; }
    if (!Number.isFinite(amt) || !/^\\d{4}-\\d{2}-\\d{2}$/.test(d)) { out.skipped.push({ row: r, why: 'رصيد أو تاريخ ناقص' }); return; }
    const rec = addRecord(STORAGE_KEYS.BALANCE_ENTRIES, { customerId: c.id, amount: Math.round(amt * 100) / 100, date: d, source, note: 'استيراد' });
    if (!rec) { out.skipped.push({ row: r, why: 'الحفظ فشل' }); return; }
    out.added++; seen.add(c.id);
  });
  out.dealers = seen.size;
  if (out.added) logAudit('', 'استيراد أرصدة بداية', `${out.added} صف لـ ${out.dealers} تاجر`);
  return out;
}"""),

 # 4) حساب الرصيد يبدأ من نقطة البداية الفعلية
 ("customers.forEach((c) => { const a = acc.get(c.id); out.set(c.id, c.openingBalance + a.sales - a.receipts - a.returns + a.adj); });",
  "customers.forEach((c) => { const a = acc.get(c.id); out.set(c.id, openingAmountOf(c) + a.sales - a.receipts - a.returns + a.adj); });"),

 # 5) كشف الحساب
 ("  const ob = Number(d.customer.openingBalance) || 0;",
  "  const ob = openingAmountOf(d.customer);"),
 ("  const ob = Number(customer.openingBalance) || 0;",
  "  const ob = openingAmountOf(customer);"),
 ("  let run = Number(customer.openingBalance) || 0;",
  "  let run = openingAmountOf(customer);"),
 ("  const opening = Math.round((prior.length ? prior[prior.length - 1].balance : (Number(customer.openingBalance) || 0)) * 100) / 100;",
  "  const opening = Math.round((prior.length ? prior[prior.length - 1].balance : openingAmountOf(customer)) * 100) / 100;"),

 # 6) التصدير
 ("  getSalesHistory, validateSalesHistory, applySalesHistory, getSalesHistorySnapshot, restoreSalesHistory, getTradeDealers,",
  "  getSalesHistory, validateSalesHistory, applySalesHistory, getSalesHistorySnapshot, restoreSalesHistory, getTradeDealers,\n  getBalanceEntries, getLatestBalanceEntry, addBalanceEntry, openingAmountOf, openingDateOf, getBalanceOverview, getBalanceHistory, importBalanceEntries,"),
])

rep('theme.js', [
 ("        ['customers.html', '💰 العملاء'],",
  "        ['customers.html', '💰 العملاء'],\n        ['balances.html', '⚖️ أرصدة البداية'],"),
])
