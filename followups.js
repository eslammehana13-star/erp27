/* سجل المتابعة: كل متابعة سجل واحد مربوط بتاجر.
   التخزين: erp_followups في localStorage بس (داخل في النسخة الاحتياطية). */
import { esc, getAll, addRecord, updateRecord, deleteRecord, STORAGE_KEYS, localToday } from './erp-data-layer.js?v=fu28';

export const FU_TYPES = ['زيارة', 'مكالمة', 'تحصيل', 'ورقة', 'أخرى'];
export const FU_STATUS = { open: 'مفتوح', waiting: 'مستني رد التاجر', done: 'اتحلت' };
const KEY = STORAGE_KEYS.FOLLOWUPS;
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const dayOf = (d) => String(d || '').slice(0, 10);

export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function listFollowups(customerId) {
  return getAll(KEY)
    .filter((f) => !customerId || f.customerId === customerId)
    .slice()
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

export function saveFollowup(data) {
  const rec = {
    customerId: data.customerId,
    date: isDate(data.date) ? data.date : localToday(),
    type: FU_TYPES.includes(data.type) ? data.type : 'أخرى',
    done: String(data.done || '').trim(),
    next: String(data.next || '').trim(),
    nextDate: isDate(data.nextDate) ? data.nextDate : '',
    status: FU_STATUS[data.status] ? data.status : 'open',
  };
  if (!rec.customerId) throw new Error('اختار تاجر الأول');
  if (!rec.done && !rec.next) throw new Error('اكتب اللي اتعمل أو الخطوة الجاية');
  const out = addRecord(KEY, rec);
  if (!out) throw new Error('تعذّر الحفظ — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية.');
  return out;
}

export function markDone(id) { return updateRecord(KEY, id, { status: 'done', closedAt: new Date().toISOString() }); }
export function pushDate(id, nextDate) { return updateRecord(KEY, id, { nextDate, status: 'open' }); }
export function reopen(id) { return updateRecord(KEY, id, { status: 'open', closedAt: null }); }
export function removeFollowup(id) { return deleteRecord(KEY, id); }

/** المتابعات المفتوحة اللي معادها النهاردة أو فات */
export function dueFollowups(today = localToday()) {
  const live = new Set(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => c.id));
  return getAll(KEY)
    .filter((f) => live.has(f.customerId) && f.status !== 'done' && isDate(f.nextDate) && f.nextDate <= today)
    .sort((a, b) => a.nextDate.localeCompare(b.nextDate));
}

/** ملخص تاجر: آخر تواصل، عدد المفتوحة، أقرب موعد، متأخر؟ */
export function dealerSummary(customerId, today = localToday()) {
  const all = getAll(KEY).filter((f) => f.customerId === customerId);
  const open = all.filter((f) => f.status !== 'done');
  const dates = open.map((f) => f.nextDate).filter(isDate).sort();
  const last = all.map((f) => dayOf(f.date)).filter(isDate).sort().pop() || null;
  const overdue = open.some((f) => isDate(f.nextDate) && f.nextDate < today);
  const dueToday = open.some((f) => f.nextDate === today);
  return { last, openCount: open.length, nextDate: dates[0] || null, overdue, dueToday };
}

export function summaryMap(today = localToday()) {
  const m = new Map();
  getAll(KEY).forEach((f) => { if (!m.has(f.customerId)) m.set(f.customerId, null); });
  [...m.keys()].forEach((id) => m.set(id, dealerSummary(id, today)));
  return m;
}

export function summaryLine(s) {
  if (!s || (!s.last && !s.openCount)) return '<span class="muted">مفيش متابعات</span>';
  const parts = [];
  if (s.last) parts.push(`آخر تواصل ${s.last}`);
  parts.push(`${s.openCount} مفتوحة`);
  if (s.nextDate) parts.push(`الجاية ${s.nextDate}`);
  return `<span class="muted">${esc(parts.join(' · '))}</span>${s.overdue ? ' <span class="badge stop">متابعة متأخرة</span>' : ''}`;
}

export function exportText(customerId) {
  const names = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name || '']));
  return listFollowups(customerId).map((f) => [
    dayOf(f.date), names.get(f.customerId) || '(محذوف)', f.type, f.done || '-', f.next || '-', f.nextDate || '-', FU_STATUS[f.status] || f.status,
  ].join('\t')).join('\n');
}
export async function copyExport(customerId) {
  const head = ['التاريخ', 'التاجر', 'النوع', 'اللي اتعمل', 'الخطوة الجاية', 'موعد الجاية', 'الحالة'].join('\t');
  const body = exportText(customerId);
  if (!body) { alert('مفيش متابعات تتصدّر'); return; }
  const text = head + '\n' + body;
  try { await navigator.clipboard.writeText(text); alert('اتنسخت المتابعات  تقدر تلصقها في إكسل أو واتساب.'); }
  catch (e) { prompt('انسخ النص:', text); }
}

/* ===== نافذة تسجيل متابعة ===== */
function ensureCss() {
  if (document.getElementById('fuCss')) return;
  const st = document.createElement('style');
  st.id = 'fuCss';
  st.textContent = `#fuBack{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px}
#fuBox{background:#fff;color:#1B1F23;border-radius:14px;padding:16px;width:100%;max-width:520px;max-height:92vh;overflow:auto;direction:rtl;font-family:inherit}
#fuBox h3{margin:0 0 10px;font-size:17px}
#fuBox .fr{display:flex;flex-direction:column;gap:3px;font-size:12px;color:#5F6A73;margin-bottom:8px}
#fuBox input,#fuBox select,#fuBox textarea{font:inherit;font-size:14px;padding:8px 10px;width:100%;border:1px solid #DDE1E4;border-radius:8px;background:#fff;color:#1B1F23}
#fuBox .two{display:grid;grid-template-columns:1fr 1fr;gap:8px}
#fuBox .acts{display:flex;gap:8px;margin-top:6px}
#fuBox .quick{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
#fuBox .quick button{padding:3px 9px;font-size:12px}
body.theme-dark #fuBox{background:#1d2126;color:#e8eaed}
body.theme-dark #fuBox input,body.theme-dark #fuBox select,body.theme-dark #fuBox textarea{background:#14171a;color:#e8eaed;border-color:#3a4046}`;
  document.head.appendChild(st);
}

export function openFollowupDialog(customerId, opts = {}) {
  ensureCss();
  const c = getAll(STORAGE_KEYS.CUSTOMERS).find((x) => x.id === customerId);
  if (!c) { alert('التاجر مش موجود'); return; }
  const today = localToday();
  const prev = listFollowups(customerId)[0];
  const back = document.createElement('div');
  back.id = 'fuBack';
  back.innerHTML = `<div id="fuBox" role="dialog" aria-modal="true">
    <h3><i class="ic" data-ic="pencil"></i> سجل متابعة — ${esc(c.name || '')}</h3>
    ${prev ? `<p class="muted" style="margin:0 0 8px;font-size:12.5px;">آخر متابعة (${esc(dayOf(prev.date))} · ${esc(prev.type)}): ${esc(prev.done || '-')}${prev.next ? ' <i class="ic" data-ic="left"></i> الجاي: ' + esc(prev.next) : ''}</p>` : ''}
    <div class="two">
      <label class="fr">التاريخ<input type="date" id="fuDate" value="${today}"></label>
      <label class="fr">النوع<select id="fuType">${FU_TYPES.map((t) => `<option ${t === (opts.type || 'زيارة') ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    </div>
    <label class="fr">اللي اتعمل<textarea id="fuDone" rows="2" placeholder="مثال: زرته واتفقنا على أوردر بوتاجاز"></textarea></label>
    <label class="fr">الخطوة الجاية<textarea id="fuNext" rows="2" placeholder="مثال: أكلمه يأكد الأوردر"></textarea></label>
    <div class="two">
      <label class="fr">موعد المتابعة الجاية<input type="date" id="fuNextDate">
        <span class="quick"><button type="button" class="secondary" data-add="1">بكرة</button><button type="button" class="secondary" data-add="3">+٣ أيام</button><button type="button" class="secondary" data-add="7">+أسبوع</button></span></label>
      <label class="fr">الحالة<select id="fuStatus"><option value="open">${FU_STATUS.open}</option><option value="waiting">${FU_STATUS.waiting}</option><option value="done">${FU_STATUS.done}</option></select></label>
    </div>
    <div class="acts"><button type="button" id="fuSave"><i class="ic" data-ic="save"></i> حفظ</button><button type="button" class="secondary" id="fuCancel">إلغاء</button></div>
  </div>`;
  document.body.appendChild(back);
  const q = (id) => back.querySelector('#' + id);
  const close = () => back.remove();
  back.addEventListener('click', (e) => {
    if (e.target === back) close();
    const a = e.target.closest('[data-add]');
    if (a) q('fuNextDate').value = addDays(today, Number(a.dataset.add));
  });
  q('fuCancel').addEventListener('click', close);
  q('fuSave').addEventListener('click', () => {
    try {
      saveFollowup({ customerId, date: q('fuDate').value, type: q('fuType').value, done: q('fuDone').value, next: q('fuNext').value, nextDate: q('fuNextDate').value, status: q('fuStatus').value });
      close();
      if (opts.onSave) opts.onSave();
    } catch (err) { alert(' ' + err.message); }
  });
  q('fuDone').focus();
}

/* ===== قايمة «متابعات النهاردة» (متأخر + النهاردة) ===== */
export function renderDueList(container, onChange) {
  const today = localToday();
  const names = new Map(getAll(STORAGE_KEYS.CUSTOMERS).map((c) => [c.id, c.name || '(محذوف)']));
  const list = dueFollowups(today);
  if (!list.length) { container.innerHTML = '<p class="muted">مفيش متابعات النهاردة أو متأخرة <i class="ic" data-ic="party"></i></p>'; return; }
  container.innerHTML = `<table><thead><tr><th>التاجر</th><th>الخطوة الجاية</th><th>الموعد</th><th></th></tr></thead><tbody>${list.map((f) => `<tr>
    <td>${esc(names.get(f.customerId))}</td>
    <td style="white-space:normal;min-width:180px;">${esc(f.next || f.done || '-')}</td>
    <td>${f.nextDate < today ? `<span class="badge stop">متأخر ${Math.round((new Date(today) - new Date(f.nextDate)) / 86400000)} يوم</span>` : '<span class="badge late">النهاردة</span>'}</td>
    <td class="row-actions"><button data-fu-done="${esc(f.id)}"><i class="ic" data-ic="check"></i> اتحلت</button><button class="secondary" data-fu-push="${esc(f.id)}" data-d="1">بكرة</button><button class="secondary" data-fu-push="${esc(f.id)}" data-d="3">+٣ أيام</button><button class="secondary" data-fu-push="${esc(f.id)}" data-d="7">+أسبوع</button></td></tr>`).join('')}</tbody></table>`;
  container.onclick = (e) => {
    const d = e.target.closest('[data-fu-done]');
    const p = e.target.closest('[data-fu-push]');
    if (d) { markDone(d.dataset.fuDone); if (onChange) onChange(); }
    else if (p) { pushDate(p.dataset.fuPush, addDays(today, Number(p.dataset.d))); if (onChange) onChange(); }
  };
}
