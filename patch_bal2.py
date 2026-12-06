import io, re, glob
def rd(p): return io.open(p, encoding='utf-8').read()
def wr(p, s): io.open(p, 'w', encoding='utf-8').write(s)
def rep(path, pairs):
    s = rd(path); n = 0
    for i, (a, b) in enumerate(pairs):
        if a not in s:
            print('%s #%d MISS' % (path, i)); continue
        s = s.replace(a, b, 1); n += 1
    wr(path, s); print('%s: %d/%d applied' % (path, n, len(pairs)))

rep('customers.html', [
 # استيراد الدالة
 ("  getAllCustomerBalances, getCustomerBalance, getOverCreditLimitCustomers, getAgingReport, customerPayType,",
  "  getAllCustomerBalances, getCustomerBalance, getOverCreditLimitCustomers, getAgingReport, customerPayType, getBalanceOverview,"),
 # بيانات أرصدة البداية جنب الرصيد
 ("  const agingMap = new Map(getAgingReport().map((r) => [r.customer.id, r.aging.buckets || {}]));",
  "  const agingMap = new Map(getAgingReport().map((r) => [r.customer.id, r.aging.buckets || {}]));\n  const balMeta = new Map(getBalanceOverview().filter((x) => x.fromEntry).map((x) => [x.id, x]));"),
 # الخلية: الرصيد + تاريخ الرصيد والمبيعات بعده
 ("""      <td class="${b > 0 ? 'debt' : b < 0 ? 'credit' : ''}">${fmt(b)}${overIds.has(c.id) ? ' 🚫' : ''}</td>""",
  """      <td class="${b > 0 ? 'debt' : b < 0 ? 'credit' : ''}">${fmt(b)}${overIds.has(c.id) ? ' 🚫' : ''}${balMeta.has(c.id) ? `<div class="muted" style="white-space:normal;font-size:11.5px;font-weight:400;">رصيد بداية ${fmt(balMeta.get(c.id).amount)} من ${esc(balMeta.get(c.id).date)} · باع بعده ${fmt(balMeta.get(c.id).salesSince)}</div>` : ''}</td>"""),
 # في وضع التعديل: تنبيه إن رصيد البداية المسجل بيتغلب على حقول الكارت
 ("""        <label class="f">الرصيد الافتتاحي<input type="number" class="e-open" value="${c.openingBalance || 0}"></label>
        <label class="f">تاريخه<input type="date" class="e-opendate" value="${c.openingBalanceDate ? String(c.openingBalanceDate).slice(0, 10) : ''}"></label>""",
  """        <label class="f">الرصيد الافتتاحي<input type="number" class="e-open" value="${c.openingBalance || 0}"></label>
        <label class="f">تاريخه<input type="date" class="e-opendate" value="${c.openingBalanceDate ? String(c.openingBalanceDate).slice(0, 10) : ''}"></label>${balMeta.has(c.id) ? `<div class="muted" style="flex-basis:100%;font-size:12px;">⚠ فيه رصيد بداية مسجل بتاريخ ${esc(balMeta.get(c.id).date)} (${fmt(balMeta.get(c.id).amount)}) وده اللي بيتحسب — الحقول دي مش بتغيّره. عدّل الرصيد من صفحة <a href="balances.html">أرصدة البداية</a>.</div>` : ''}"""),
])

# رفع نسخة ملفات الـ JS اللي اتغيّرت
for f in glob.glob('*.html'):
    s = rd(f); o = s
    s = s.replace('erp-data-layer.js?v=fu8', 'erp-data-layer.js?v=fu9')
    s = s.replace('theme.js?v=live4', 'theme.js?v=live5')
    if s != o: wr(f, s)
print('versions bumped')
