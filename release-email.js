/* إيميل الريليز: بيطلع الإيميل بصيغة إسلام. مفيش تخزين: بيقرا الأوردرات بس. */
import { esc, getAll, STORAGE_KEYS } from './erp-data-layer.js?v=fu28';

export const CASES = {
  balance: { label: 'رصيد', word: 'balance' },
  transfer: { label: 'تحويل أو إيداع', word: 'transfer' },
  check: { label: 'شيك', word: 'check' },
};
/* الجمل زي ما إملاها إسلام بالظبط (بما فيها كتابته) */
export const LINES = {
  greeting: 'Dears All,',
  sap: 'Kindly note that, the orders below have been created on SAP as the table below, please proceed with the orders.',
  to: 'Dear Mariam,',
  balance: (n) => `Kindly note that the customer (${n}) had a balance, please check and release.`,
  transfer: (n) => `Kindly find the transfer note that the customer (${n}) had a balance, please check and release.`,
  check: (n) => `Kindly find the check (${n}), please check and release.`,
};
export const COLS = ['Customer Name', 'SO:', 'Finance Release', 'Delivery No', 'ETD', 'notes'];

/** rows: [{ name, so, kase, hasBalance, note }] */
export function buildEmail(rows) {
  const sentences = [];
  rows.filter((r) => r.kase === 'balance').forEach((r) => sentences.push(LINES.balance(r.name)));
  rows.filter((r) => r.kase === 'transfer' && r.hasBalance).forEach((r) => sentences.push(LINES.transfer(r.name)));
  rows.filter((r) => r.kase === 'check').forEach((r) => sentences.push(LINES.check(r.name)));
  const seen = new Set();
  for (let i = sentences.length - 1; i >= 0; i--) { if (seen.has(sentences[i])) sentences.splice(i, 1); else seen.add(sentences[i]); }
  const table = rows.map((r) => [r.name, r.so, r.fin || '', r.del || '', r.etd || '', CASES[r.kase].word + (r.note ? ' - ' + r.note : '')]);
  const textLines = [LINES.greeting, LINES.sap, ''];
  if (sentences.length) textLines.push(LINES.to, ...sentences, '');
  textLines.push(COLS.join('\t'), ...table.map((t) => t.join('\t')));
  const htmlTable = `<table border="1" cellpadding="4" cellspacing="0" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt;direction:ltr"><thead><tr>${COLS.map((c) => `<th style="background:#f2f2f2;text-align:left">${esc(c)}</th>`).join('')}</tr></thead><tbody>${table.map((t) => `<tr>${t.map((c) => `<td>${esc(c) || '&nbsp;'}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const html = `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt;direction:ltr"><p>${esc(LINES.greeting)}<br>${esc(LINES.sap)}</p>${sentences.length ? `<p>${esc(LINES.to)}<br>${sentences.map(esc).join('<br>')}</p>` : ''}${htmlTable}</div>`;
  return { text: textLines.join('\n'), html, sentences };
}

function css() {
  if (document.getElementById('reCss')) return;
  const st = document.createElement('style');
  st.id = 'reCss';
  st.textContent = `#reBack{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px}
#reBox{background:#fff;color:#1B1F23;border-radius:14px;padding:16px;width:100%;max-width:900px;max-height:94vh;overflow:auto;direction:rtl;font-family:inherit}
#reBox h3{margin:0 0 8px;font-size:17px}#reBox table{border-collapse:collapse;width:100%;font-size:13px}
#reBox th,#reBox td{border-bottom:1px solid #E6E9EC;padding:6px 8px;text-align:right;vertical-align:middle}
#reBox select,#reBox input[type=text]{font:inherit;font-size:13px;padding:5px 8px;border:1px solid #DDE1E4;border-radius:8px;background:#fff;color:#1B1F23}
#reBox .warn{background:#FFF4E5;border:1px solid #E8B35A;border-radius:8px;padding:8px 10px;margin:8px 0;font-size:13px}
#reBox .out{direction:ltr;text-align:left;background:#FAFAFA;border:1px solid #DDE1E4;border-radius:10px;padding:12px;margin-top:10px;font-family:Calibri,Arial,sans-serif;font-size:14px;white-space:normal}
#reBox .out table{width:auto}#reBox .out th,#reBox .out td{border:1px solid #999;text-align:left;padding:4px 8px}
#reBox .acts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}`;
  document.head.appendChild(st);
}

async function copyRich(html, text) {
  try {
    if (window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    } else await navigator.clipboard.writeText(text);
    return true;
  } catch { return false; }
}

export function openReleaseEmail(opts = {}) {
  css();
  const custs = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c]));
  const all = getAll(STORAGE_KEYS.SALES_ORDERS).filter((o) => !o.voided && !o.deferred && o.status === 'confirmed')
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const withNo = all.filter((o) => String(o.orderNumber || '').trim());
  const noNo = all.filter((o) => !String(o.orderNumber || '').trim());
  const back = document.createElement('div');
  back.id = 'reBack';
  back.innerHTML = `<div id="reBox" role="dialog" aria-modal="true"><h3><i class="ic" data-ic="mail"></i> إيميل الريليز</h3>
  <p class="muted" style="margin:0 0 6px;font-size:12.5px">اختار الأوردرات المؤكدة وحدد حالة كل واحد. الرقم بيتاخد من رقم الساب اللي كتبته بعد الحفظ.</p>
  ${noNo.length ? `<div class="warn"><i class="ic" data-ic="warn"></i> <b>لسه من غير رقم ساب</b> (مش داخلين في الإيميل): ${noNo.map((o) => esc(custs.get(o.customerId)?.name || '(محذوف)')).join('، ')}</div>` : ''}
  ${withNo.length ? `<table><thead><tr><th></th><th>التاجر</th><th>رقم الساب</th><th>الحالة</th><th>عنده رصيد؟</th><th>ملاحظة (اختياري)</th></tr></thead><tbody>${withNo.map((o, i) => `<tr data-i="${i}">
    <td><input type="checkbox" class="rSel"></td><td>${esc(custs.get(o.customerId)?.name || '(محذوف)')}</td><td dir="ltr">${esc(String(o.orderNumber).trim())}</td>
    <td><select class="rCase">${Object.entries(CASES).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></td>
    <td><input type="checkbox" class="rBal" ${(opts.getBalance ? opts.getBalance(o.customerId) > 0 : true) ? 'checked' : ''} title="بيأثر على جملة التحويل بس"></td><td><input type="text" class="rNote" style="width:140px"></td></tr>`).join('')}</tbody></table>` : '<p>مفيش أوردرات مؤكدة برقم ساب.</p>'}
  <div id="reOut"></div>
  <div class="acts"><button type="button" id="reGen">إنشاء الإيميل</button><button type="button" class="secondary" id="reCopy" disabled>نسخ الإيميل (للإيميل بجدول)</button><button type="button" class="secondary" id="reCopyTxt" disabled>نسخ نص عادي</button><button type="button" class="secondary" id="reRelease" disabled title="بيحوّل الأوردرات اللي في الإيميل لحالة Release عشان ما تتكررش"><i class="ic" data-ic="right"></i> حوّل المختارين لـ Release</button><button type="button" class="secondary" id="reClose">إغلاق</button></div></div>`;
  document.body.appendChild(back);
  const q = (s) => back.querySelector(s);
  let cur = null;
  back.addEventListener('click', (e) => { if (e.target === back) back.remove(); });
  q('#reClose').addEventListener('click', () => back.remove());
  const gather = () => [...back.querySelectorAll('tbody tr[data-i]')].filter((tr) => tr.querySelector('.rSel').checked).map((tr) => {
    const o = withNo[Number(tr.dataset.i)];
    return { name: custs.get(o.customerId)?.name || '(محذوف)', so: String(o.orderNumber).trim(), kase: tr.querySelector('.rCase').value, hasBalance: tr.querySelector('.rBal').checked, note: tr.querySelector('.rNote').value.trim(), fin: o.financeRelease || '', del: o.deliveryNo || '', etd: o.etd || '' };
  });
  q('#reGen').addEventListener('click', () => {
    const rows = gather();
    if (!rows.length) { alert('اختار أوردر واحد على الأقل'); return; }
    cur = buildEmail(rows); cur.orders = [...back.querySelectorAll('tbody tr[data-i]')].filter((tr) => tr.querySelector('.rSel').checked).map((tr) => withNo[Number(tr.dataset.i)]);
    q('#reOut').innerHTML = `<div class="out">${cur.html}</div>`;
    q('#reCopy').disabled = false; q('#reRelease').disabled = !opts.setRelease; q('#reCopyTxt').disabled = false;
  });
  q('#reCopy').addEventListener('click', async () => { alert((await copyRich(cur.html, cur.text)) ? 'تم نسخ الإيميل ' : 'تعذّر النسخ التلقائي'); });
  q('#reCopyTxt').addEventListener('click', async () => { try { await navigator.clipboard.writeText(cur.text); alert('تم نسخ النص '); } catch { alert('تعذّر النسخ التلقائي'); } });
  q('#reRelease').addEventListener('click', () => {
    if (!cur || !confirm(`تحويل ${cur.orders.length} أوردر لحالة Release؟ (بيختفوا من الاختيار هنا)`)) return;
    try { cur.orders.forEach((o) => opts.setRelease(o.id)); alert('اتحوّلوا لـ Release '); back.remove(); if (opts.onDone) opts.onDone(); } catch (e) { alert(' ' + (e.message || e)); }
  });
}
