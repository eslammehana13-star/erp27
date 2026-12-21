// خطة 2027: تارجت 5,090 قطعة بالفاميلي والشهور، وتوزيعه على التجار على أساس المسلَّم 2026.
// المصدر الوحيد للمسلَّم = deliveredFamilyMatrix من dealer-targets.js (Line-level delivered + المرتجعات بالسالب).
// مفيش أي حساب جديد للبيع هنا، ومفيش لمس لأي مفتاح تخزين قديم — خطة 2027 في مفتاح جديد لوحده.
import { esc, getAll, STORAGE_KEYS, getModelFamily, getFamilies, isTradeDealer, localToday, fmtNum } from './erp-data-layer.js?v=rz2';
import { deliveredFamilyMatrix } from './dealer-targets.js?v=r5';
import { MONTHS } from './erp-constants.js?v=r4';

const KEY = STORAGE_KEYS.TARGET_2027;   // نفس مفتاح النسخة الاحتياطية (خطة 2027 بقت بتترجّع مع الباك أب)
const FAM = ['FS90', 'PCG', 'PLC', 'PRF', 'PDC', 'PCP/SDA'];
const FAM_AR = { FS90: 'بوتاجازات 90 (FS90)', PCG: 'طبخ مدمج (PCG) — بدون FS90', PLC: 'غسالات (PLC)', PRF: 'ثلاجات (PRF)', PDC: 'غسالات أطباق (PDC)', 'PCP/SDA': 'أجهزة صغيرة (PCP/SDA)' };
const FT = [1537, 388, 340, 499, 978, 1348];
const MT = [764, 305, 713, 305, 255, 458, 407, 407, 458, 254, 560, 204];
const BASE_MATRIX = [[231, 92, 215, 92, 78, 138, 123, 123, 138, 77, 169, 61], [59, 23, 54, 23, 19, 35, 31, 31, 35, 19, 43, 16], [50, 22, 47, 21, 17, 30, 26, 26, 30, 19, 36, 16], [74, 29, 69, 30, 25, 47, 42, 42, 44, 24, 54, 19], [147, 58, 139, 58, 49, 87, 77, 77, 90, 48, 110, 38], [203, 81, 189, 81, 67, 121, 108, 108, 121, 67, 148, 54]];
const APP_FAMS = ['بوتاجازات', 'أفران', 'أسطح طبخ', 'شفاطات', 'غسالات', 'غسالات أطباق', 'ثلاجات', 'ميكروويف', 'مكانس', 'مكاوي', 'تحضير الطعام', 'مشروبات'];
const DEFAULT_MAP = { FS90: ['بوتاجازات'], PCG: ['أفران', 'أسطح طبخ', 'شفاطات'], PLC: ['غسالات'], PRF: ['ثلاجات'], PDC: ['غسالات أطباق'], 'PCP/SDA': ['ميكروويف', 'مكانس', 'مكاوي', 'تحضير الطعام', 'مشروبات'] };
const DEFAULT_GUARD = { maxGrowthPct: 40 };
const N = 6, M = 12;
const sum = (a) => a.reduce((x, y) => x + (Number(y) || 0), 0);
const fmt = (n) => fmtNum(n, { mode: 'raw' });

/* ---------------- الخطة: تحميل/حفظ ---------------- */
function fresh() {
  return { v: 2, year: 2027, familyTotals: FT.slice(), monthTotals: MT.slice(), matrix: BASE_MATRIX.map((r) => r.slice()),
    mapping: JSON.parse(JSON.stringify(DEFAULT_MAP)), guard: { ...DEFAULT_GUARD }, starters: {}, tradeOnly: true, updatedAt: null };
}
function loadPlan() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    const o = JSON.parse(raw);
    if (!o || !Array.isArray(o.matrix) || o.matrix.length !== N) return fresh();
    const p = fresh();
    p.matrix = o.matrix.map((r) => (Array.isArray(r) && r.length === M ? r.map((v) => Math.max(Math.round(Number(v) || 0), 0)) : null));
    if (p.matrix.some((r) => !r)) return fresh();
    p.mapping = o.mapping && typeof o.mapping === 'object' ? o.mapping : p.mapping;
    p.guard = { ...DEFAULT_GUARD, ...(o.guard || {}) };
    p.starters = o.starters && typeof o.starters === 'object' ? o.starters : {};
    p.tradeOnly = o.tradeOnly !== false;
    p.updatedAt = o.updatedAt || null;
    return p;
  } catch (e) { return fresh(); }
}
let plan = loadPlan();
function savePlan() {
  plan.updatedAt = new Date().toISOString();
  try { localStorage.setItem(KEY, JSON.stringify(plan)); }
  catch (e) { alert('تعذّر حفظ الخطة — المساحة ممتلئة على الأرجح. اعمل نسخة احتياطية وفرّغ مساحة.'); }
}
const marginsOk = () => plan.matrix.every((r, i) => sum(r) === FT[i]) && Array.from({ length: M }, (_, j) => sum(plan.matrix.map((r) => r[j]))).every((v, j) => v === MT[j]);

/* ---------------- إعادة التوازن بعد أي تعديل (IPF + تقريب بيحافظ على الإجماليات) ---------------- */
function ipf(seed, fixed) {
  const x = seed.map((r) => r.map((v) => Math.max(Number(v) || 0, 0)));
  const v = x[fixed[0]][fixed[1]];
  for (let it = 0; it < 300; it++) {
    for (let i = 0; i < N; i++) {
      const s = sum(x[i]) - (i === fixed[0] ? v : 0), t = FT[i] - (i === fixed[0] ? v : 0);
      if (s > 1e-9 && t > 0) { const f = t / s; for (let j = 0; j < M; j++) if (!(i === fixed[0] && j === fixed[1])) x[i][j] *= f; }
    }
    for (let j = 0; j < M; j++) {
      const s = sum(x.map((r) => r[j])) - (j === fixed[1] ? v : 0), t = MT[j] - (j === fixed[1] ? v : 0);
      if (s > 1e-9 && t > 0) { const f = t / s; for (let i = 0; i < N; i++) if (!(i === fixed[0] && j === fixed[1])) x[i][j] *= f; }
    }
  }
  return x;
}
function rebalance(i0, j0, v) {
  const seed = plan.matrix.map((r) => r.slice()); seed[i0][j0] = v;
  const x = ipf(seed, [i0, j0]);
  const base = x.map((r) => r.map((c) => Math.max(0, Math.floor(c))));
  base[i0][j0] = v;
  const rd = FT.map((t, i) => t - sum(base[i]));
  const cd = MT.map((t, j) => t - sum(base.map((r) => r[j])));
  const fixed = (i, j) => i === i0 && j === j0;
  let guard = 0;
  while (rd.some((z) => z !== 0) && guard++ < 20000) {
    let moved = false;
    for (let i = 0; i < N && !moved; i++) for (let j = 0; j < M && !moved; j++) {
      if (rd[i] > 0 && cd[j] > 0 && !fixed(i, j)) { base[i][j]++; rd[i]--; cd[j]--; moved = true; }
    }
    for (let i = 0; i < N && !moved; i++) for (let j = 0; j < M && !moved; j++) {
      if (rd[i] < 0 && cd[j] < 0 && !fixed(i, j) && base[i][j] > 0) { base[i][j]--; rd[i]++; cd[j]++; moved = true; }
    }
    if (!moved) {
      const pi = rd.findIndex((z) => z > 0), pj = cd.findIndex((z) => z > 0);
      if (pi >= 0 && pj >= 0) {
        let pick = null;
        for (let i2 = 0; i2 < N; i2++) for (let j2 = 0; j2 < M; j2++) {
          if (i2 === pi || j2 === pj || fixed(i2, j2) || fixed(pi, j2) || fixed(i2, pj) || base[i2][j2] <= 0) continue;
          if (!pick) pick = [i2, j2];
        }
        if (pick) { base[pi][pick[1]]++; base[pick[0]][pj]++; base[pick[0]][pick[1]]--; rd[pi]--; cd[pj]--; moved = true; }
      }
    }
    if (!moved) break;
  }
  return rd.every((z) => z === 0) && cd.every((z) => z === 0) ? base : null;
}

/* ---------------- المسلَّم من البرنامج (نفس مصدر التارجت) ---------------- */
const matrix = { all: deliveredFamilyMatrix({ from: '2024-01-01', to: '2027-12-31' }) };
function famListFor(planFam) { return (plan.mapping && plan.mapping[planFam]) || []; }
function base2026(cid, planFam) {
  const rec = matrix.all.get(cid); if (!rec) return 0;
  const y = rec.byYear.get('2026'); if (!y) return 0;
  return sum(famListFor(planFam).map((f) => y.get(f) || 0));
}
function bestYear(cid, planFam) {
  const rec = matrix.all.get(cid); if (!rec) return 0;
  let best = 0;
  rec.byYear.forEach((y) => { const v = sum(famListFor(planFam).map((f) => y.get(f) || 0)); if (v > best) best = v; });
  return best;
}
function actualMonth(cid, planFam, ym) {
  const rec = matrix.all.get(cid); if (!rec) return 0;
  const m = rec.byMonth.get(ym); if (!m) return 0;
  return sum(famListFor(planFam).map((f) => m.get(f) || 0));
}

/* ---------------- التجار ---------------- */
function dealers() {
  const all = getAll(STORAGE_KEYS.CUSTOMERS).filter((c) => !c.archived);
  const list = plan.tradeOnly ? all.filter((c) => isTradeDealer(c.code)) : all;
  return list.slice().sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
}

/* ---------------- التوزيع: نمو موحّد لكل فاميلي، والسقف حد للتاجر مش حوض يتوزّع ----------------
   القواعد:
   1. السقف حد لكل تاجر على حدة — مفيش تاجر بياخد زيادة تاجر تاني عشان نوصل لرقم الفاميلي.
   2. لو السقف مش مكفّي، التوزيع بيقف عند السقف والناقص بيظهر صريح (كام السقف بيغطي، والنمو الموحّد المطلوب للخطة).
   3. لو السقف مش ماسك، كل تجار الفاميلي بنفس نسبة النمو بالظبط، والنسبة من مسحوبات 2026 المسلَّمة.
   4. التاجر اللي مالوش مسحوبات 2026 مبياخدش حاجة غير لو إنت كتبتله بداية بنفسك — والبدايات مش بتتوزّع تلقائيًا على أي فاميلي.
----------------------------------------------------------------------------------------- */
function startersFor(cid) { return (plan.starters && plan.starters[cid]) || {}; }
function starterOf(cid, fam) { return Math.max(0, Math.round(Number(startersFor(cid)[fam]) || 0)); }
const total2026 = (cid) => FAM.reduce((s, f) => s + base2026(cid, f), 0);

function largestRemainder(raw, total) {
  const out = raw.map((v) => Math.max(0, Math.floor(v)));
  let left = Math.round(total) - sum(out);
  const frac = raw.map((v, i) => [v - Math.floor(v), i]);
  if (left > 0) {
    const order = frac.slice().sort((a, b) => b[0] - a[0]);
    let k = 0;
    while (left > 0 && order.length) { out[order[k % order.length][1]]++; left--; k++; if (k > 100000) break; }
  } else if (left < 0) {
    const order = frac.slice().sort((a, b) => a[0] - b[0]);
    let k = 0;
    while (left < 0 && order.length) { const i = order[k % order.length][1]; if (out[i] > 0) { out[i]--; left++; } k++; if (k > 100000) break; }
  }
  return out;
}

function allocate(famIdx, target, ds) {
  const fam = FAM[famIdx];
  const capPct = Math.max(0, Number(plan.guard.maxGrowthPct) || 0);
  const capMult = 1 + capPct / 100;
  const bases = ds.map((c) => Math.max(base2026(c.id, fam), 0));
  const starters = ds.map((c) => starterOf(c.id, fam));
  const starterTotal = sum(starters);
  const baseTotal = sum(bases);
  const activePool = Math.max(target - starterTotal, 0);
  const neededMult = baseTotal > 0 ? activePool / baseTotal : null;
  const capped = neededMult != null && neededMult > capMult + 1e-9;
  const rateMult = neededMult == null ? null : Math.min(neededMult, capMult);
  // لو السقف ماسك: كل تاجر بياخد floor(مسحوباته × السقف) بالظبط — مفيش تقريب لفوق يعدّي السقف
  const share = capped
    ? bases.map((b) => (b > 0 ? Math.floor(b * capMult) : 0))
    : largestRemainder(bases.map((b) => (b > 0 ? b * (rateMult || 0) : 0)), baseTotal > 0 ? Math.min(activePool, Math.round(baseTotal * (rateMult || 0))) : 0);
  const activeTotal = sum(share);
  const out = share.map((v, i) => (bases[i] > 0 ? v : 0) + starters[i]);
  const total = sum(out);
  const summary = { fam, famIdx, target, baseTotal, starterTotal, activeTotal, total, shortfall: target - total,
    neededMult, rateMult, capped, capPct, overStarters: starterTotal > target };
  const rows = ds.map((c, i) => {
    const base = bases[i], qty = out[i], starter = starters[i], best = bestYear(c.id, fam);
    const mult = base > 0 ? qty / base : null;
    let why;
    if (base > 0 && capped && rateMult === 0) why = `مسحوباته 2026 في ${fam}: ${fmt(base)} — البدايات المكتوبة غطّت تارجت الفاميلي كله، فمفيش توزيع على اللي عندهم تاريخ.`;
    else if (base > 0 && capped) why = `مسحوباته 2026 في ${fam}: ${fmt(base)} — السقف ${capPct}% بيخلي أقصى رقم ${fmt(qty)} (×${capMult.toFixed(2)})، والسقف هو اللي وقف الرقم مش نسبته.`;
    else if (base > 0) why = `مسحوباته 2026 في ${fam}: ${fmt(base)} — نفس نمو الفاميلي الموحّد ×${rateMult.toFixed(2)}.`;
    else if (starter > 0) why = `مالوش مسحوبات 2026 في ${fam} — بداية كتبتها إنت بنفسك (${fmt(starter)}).`;
    else why = `مالوش مسحوبات 2026 في ${fam} — ومن غير بداية مكتوبة مفيش تارجت.`;
    return { dealer: c, base, qty, active: qty - starter, starter, best, why, mult,
      pct: mult == null ? null : (mult - 1) * 100, kind: base > 0 ? 'active' : starter > 0 ? 'starter' : 'new',
      warn: best > base && qty > best, fam, famIdx };
  });
  return { rows, summary };
}
function yearAllocation() {
  const ds = dealers();
  const rows = [];
  const fams = [];
  for (let f = 0; f < N; f++) {
    const a = allocate(f, FT[f], ds);
    fams.push(a.summary);
    a.rows.forEach((r) => { if (r.base > 0 || r.qty > 0) rows.push(r); });
  }
  return { ds, rows, fams };
}

/* ---------------- الرسم ---------------- */
const $ = (id) => document.getElementById(id);
const growthCell = (r) => {
  if (r.base <= 0) return r.starter > 0 ? '<span class="muted">بداية</span>' : '<span class="muted">—</span>';
  const m = r.mult;
  const cls = m > 1.6 ? 'warn' : m > 1 ? 'ok' : '';
  return `<span class="${cls}">×${m.toFixed(2)}</span> <span class="muted">(${r.pct >= 0 ? '+' : ''}${Math.round(r.pct)}%)</span>`;
};
// الناقص بيُجمع بالموجب بس: زيادة فاميلي مبتغطيش نقص فاميلي تانية
const shortfallOf = (fams) => sum(fams.map((x) => Math.max(0, x.shortfall)));
const surplusOf = (fams) => sum(fams.map((x) => Math.max(0, -x.shortfall)));
function renderKpis() {
  const { ds, fams } = yearAllocation();
  const distributed = sum(fams.map((x) => x.total));
  const shortfall = shortfallOf(fams);
  const surplus = surplusOf(fams);
  const shortFams = fams.filter((x) => x.shortfall > 0);
  const starters = sum(fams.map((x) => x.starterTotal));
  const ok = marginsOk();
  $('p27Kpis').innerHTML = [
    ['إجمالي التارجت 2027', fmt(sum(FT)) + ' قطعة', 'ok'],
    ['الموزّع على التجار', fmt(distributed) + ' قطعة', shortfall > 0 ? 'warn' : 'ok'],
    ['الناقص عن الخطة', shortfall > 0 ? fmt(shortfall) + ' قطعة' : 'مفيش', shortfall > 0 ? 'bad' : 'ok'],
    ['فاميلي فيها ناقص', shortFams.length ? fmt(shortFams.length) + ' من ' + fmt(N) : 'مفيش', shortFams.length ? 'bad' : 'ok'],
    ['زيادة عن الخطة', surplus > 0 ? '+' + fmt(surplus) + ' قطعة' : 'مفيش', surplus > 0 ? 'warn' : 'ok'],
    ['بدايات مكتوبة للتجار الجدد', fmt(starters) + ' قطعة', ''],
    ['التجار الموزّعين', fmt(ds.length), ''],
    ['الإجماليات', ok ? '5,090 ✓ بالعيلة وبالشهر' : 'مختلفة — راجع الخطة', ok ? 'ok' : 'bad'],
  ].map(([l, v, cls]) => `<div class="kpi card"><div class="label muted">${l}</div><div class="value ${cls}">${v}</div></div>`).join('');
}
function renderPlan() {
  const head = `<thead><tr><th>الفاميلي</th>${MONTHS.map((m) => `<th>${m}</th>`).join('')}<th>الإجمالي</th></tr></thead>`;
  const body = plan.matrix.map((row, i) => `<tr><th style="text-align:right;white-space:nowrap">${esc(FAM_AR[FAM[i]] || FAM[i])}</th>${row.map((v, j) => `<td><input type="number" min="0" step="1" class="p27cell" data-f="${i}" data-m="${j}" value="${v}" style="width:58px;padding:4px 6px;font-size:13px"></td>`).join('')}<td class="ok"><b>${fmt(sum(row))}</b></td></tr>`).join('');
  const tot = `<tr><th style="text-align:right">إجمالي الشهر</th>${Array.from({ length: M }, (_, j) => `<td><b>${fmt(sum(plan.matrix.map((r) => r[j])))}</b></td>`).join('')}<td class="ok"><b>${fmt(sum(plan.matrix.flat()))}</b></td></tr>`;
  $('p27PlanTbl').innerHTML = head + '<tbody>' + body + tot + '</tbody>';
  const ok = marginsOk();
  $('p27PlanNote').innerHTML = ok
    ? `الإجمالي ${fmt(sum(plan.matrix.flat()))} قطعة — كل فاميلي بيساوي رقمها وكل شهر بيساوي رقمه. أي تعديل بيعيد التوازن لوحده.`
    : `<span class="bad">الإجماليات مش مظبوطة — اضغط «استعادة الخطة الأصلية».</span>`;
  $('p27PlanTbl').querySelectorAll('.p27cell').forEach((inp) => {
    inp.addEventListener('change', () => {
      const i = Number(inp.dataset.f), j = Number(inp.dataset.m);
      const v = Math.max(0, Math.round(Number(inp.value) || 0));
      const lim = Math.min(FT[i], MT[j]);
      if (v > lim) { alert(`أقصى رقم ممكن في الخلية دي ${fmt(lim)} عشان الإجماليات تفضل مظبوطة.`); inp.value = plan.matrix[i][j]; return; }
      const next = rebalance(i, j, v);
      if (!next) { alert('الرقم ده مش ممكن مع الإجماليات — جرّب رقم أقرب للقيمة الحالية.'); inp.value = plan.matrix[i][j]; return; }
      plan.matrix = next; savePlan(); renderAll();
    });
  });
}
function renderFamSum() {
  const { fams } = yearAllocation();
  const capped = fams.filter((x) => x.shortfall > 0);
  const lines = capped.filter((x) => x.capped && x.neededMult != null).map((x) => `<li><b>${esc(x.fam)}</b>: السقف (${x.capPct}%) بيوصل <b>${fmt(x.total)}</b> من ${fmt(x.target)} — ناقص <b class="bad">${fmt(x.shortfall)}</b> قطعة. عشان توصل للخطة محتاج نمو موحّد <b dir="ltr" style="display:inline-block">×${x.neededMult.toFixed(2)}</b> (${Math.round((x.neededMult - 1) * 100)}%) لكل تجار الفاميلي، وده فوق السقف.</li>`).join('');
  $('p27FamSum').innerHTML = `<table><thead><tr><th>الفاميلي</th><th>تارجت 2027</th><th>مسحوبات 2026</th><th>بدايات</th><th>موزّع</th><th>ناقص</th><th>النمو المطلوب للخطة</th><th>النمو المستخدم</th></tr></thead><tbody>
    ${fams.map((x) => `<tr><td><b>${esc(x.fam)}</b></td><td>${fmt(x.target)}</td><td>${fmt(x.baseTotal)}</td><td>${fmt(x.starterTotal)}</td>
      <td><b>${fmt(x.total)}</b></td><td class="${x.shortfall > 0 ? 'bad' : x.shortfall < 0 ? 'warn' : 'ok'}">${x.shortfall > 0 ? fmt(x.shortfall) : x.shortfall < 0 ? 'زيادة +' + fmt(-x.shortfall) : '—'}</td>
      <td>${x.starterTotal >= x.target && x.target > 0 ? '<span class="warn">البدايات غطّت الخطة</span>' : x.neededMult == null ? '<span class="muted">مفيش مبيعات 2026</span>' : '<span dir="ltr" style="display:inline-block">×' + x.neededMult.toFixed(2) + '</span> <span class="muted">(' + Math.round((x.neededMult - 1) * 100) + '%)</span>'}</td>
      <td>${x.rateMult == null ? '<span class="muted">—</span>' : x.rateMult === 0 && x.starterTotal > 0 ? '<span class="warn">البدايات غطّت الخطة</span>' : '<span dir="ltr" style="display:inline-block">×' + x.rateMult.toFixed(2) + '</span>'}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>الإجمالي</th><th>${fmt(sum(fams.map((x) => x.target)))}</th><th></th><th>${fmt(sum(fams.map((x) => x.starterTotal)))}</th><th class="${shortfallOf(fams) > 0 ? 'warn' : 'ok'}">${fmt(sum(fams.map((x) => x.total)))}</th><th class="${shortfallOf(fams) > 0 ? 'bad' : surplusOf(fams) > 0 ? 'warn' : 'ok'}">${shortfallOf(fams) > 0 ? fmt(shortfallOf(fams)) : surplusOf(fams) > 0 ? 'زيادة +' + fmt(surplusOf(fams)) : '—'}</th><th></th><th></th></tr></tfoot></table>
    ${capped.length ? `<p class="hint bad">${fmt(capped.length)} فاميلي فيها ناقص عن الخطة — والناقص ظاهر فوق مش متوزّع على حد:</p><ul class="muted" style="margin:4px 18px 0 0;padding:0;font-size:13px;line-height:1.9">${lines}</ul>` : `<p class="hint ok">مفيش ناقص — التوزيع موزّع ${fmt(sum(fams.map((x) => x.total)))} من ${fmt(sum(fams.map((x) => x.target)))}.</p>`}`;
}
function renderStarters() {
  const showAll = !!($('p27StartAll') && $('p27StartAll').checked);
  const dsAll = dealers();
  const list = showAll ? dsAll : dsAll.filter((c) => total2026(c.id) <= 0);
  if (!list.length) { $('p27Starters').innerHTML = `<p class="hint muted">كل التجار عندهم مسحوبات مسلَّمة في 2026 في كل الفاميلي. لو عايز تحط بداية لتاجر في فاميلي معيّن، علّم «وريني كل التجار».</p>`; return; }
  $('p27Starters').innerHTML = `<p class="hint muted">مفيش أي بداية بتتحسب لوحدها: اللي تكتبه هنا بس هو اللي بيتحسب، وبيتخصم من تارجت الفاميلي قبل التوزيع — مش بياخد من حد، ومش بينزل تلقائي في أكبر فاميلي. الخانة اللي جنبها مسحوبات 2026 مش بداية، دي أرقامه الفعلية.</p>
    <div style="overflow-x:auto"><table><thead><tr><th>التاجر</th>${FAM.map((f) => `<th>${esc(f)}</th>`).join('')}<th>إجمالي البدايات</th></tr></thead><tbody>
    ${list.map((c) => `<tr><td style="white-space:nowrap">${esc(c.code || '')} ${esc(c.name || '')}</td>${FAM.map((f) => {
      const b = base2026(c.id, f);
      if (b > 0) return `<td><span class="muted" title="مسحوبات 2026">${fmt(b)}</span></td>`;
      return `<td><input type="number" min="0" step="1" class="p27start" data-cid="${esc(c.id)}" data-fam="${esc(f)}" value="${starterOf(c.id, f) || ''}" placeholder="—" style="width:64px;padding:4px 6px;font-size:13px"></td>`;
    }).join('')}<td><b>${fmt(FAM.reduce((s2, f) => s2 + starterOf(c.id, f), 0))}</b></td></tr>`).join('')}
    </tbody></table></div>`;
  $('p27Starters').querySelectorAll('.p27start').forEach((inp) => {
    inp.addEventListener('change', () => {
      const cid = inp.dataset.cid, fam = inp.dataset.fam;
      const famIdx = FAM.indexOf(fam);
      const others = dealers().reduce((s2, c2) => s2 + (c2.id === cid ? 0 : starterOf(c2.id, fam)), 0);
      const room = Math.max(0, (FT[famIdx] || 0) - others);
      let v = Math.max(0, Math.round(Number(inp.value) || 0));
      if (v > room) {
        v = room;
        inp.value = v || '';
        alert(`بداية ${fam} مش ممكن تعدّي تارجت الفاميلي (${fmt(FT[famIdx] || 0)} قطعة) — الباقي المتاح ${fmt(room)}.`);
      }
      plan.starters = plan.starters || {};
      const rec = { ...(plan.starters[cid] || {}) };
      if (v > 0) rec[fam] = v; else delete rec[fam];
      plan.starters[cid] = rec;
      savePlan(); renderAll();
    });
  });
}
function renderMapping() {
  const fams = [...new Set([...APP_FAMS, ...getFamilies()])];
  const ds = dealers();
  $('p27Map').innerHTML = `<p class="muted">البرنامج بيصنّف الأصناف بعائلات عربي، والتارجت جاي بعائلات الساب. الربط ده هو اللي بيحدد مسحوبات كل تاجر في كل عيلة — عدّله لو مش مطابق.</p>
    <table><thead><tr><th>عيلة الخطة</th><th>عائلات البرنامج اللي بتتحسب عليها</th><th>مسحوبات 2026 (قطع)</th></tr></thead><tbody>
    ${FAM.map((f) => {
      const chosen = famListFor(f);
      const b = ds.reduce((s, c) => s + base2026(c.id, f), 0);
      return `<tr><td><b>${esc(FAM_AR[f] || f)}</b></td><td style="white-space:normal">${fams.map((a) => `<label class="muted" style="margin-inline-end:10px;white-space:nowrap"><input type="checkbox" class="p27map" data-f="${esc(f)}" value="${esc(a)}" ${chosen.includes(a) ? 'checked' : ''}> ${esc(a)}</label>`).join('')}</td><td>${fmt(b)}</td></tr>`;
    }).join('')}</tbody></table>`;
  $('p27Map').querySelectorAll('.p27map').forEach((cb) => cb.addEventListener('change', () => {
    const f = cb.dataset.f;
    const list = new Set(famListFor(f));
    if (cb.checked) list.add(cb.value); else list.delete(cb.value);
    plan.mapping[f] = [...list]; savePlan(); renderAll();
  }));
}
function renderAlloc() {
  const { rows, fams } = yearAllocation();
  $('p27AllocTbl').innerHTML = `<thead><tr><th>التاجر</th><th>الفاميلي</th><th>مسحوبات 2026</th><th>تارجت 2027</th><th>النمو</th><th>ليه خد الرقم ده</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td style="white-space:nowrap">${esc(r.dealer.code || '')} ${esc(r.dealer.name || '')}</td><td>${esc(r.fam)}</td><td>${fmt(r.base)}</td><td><b>${fmt(r.qty)}</b></td>
      <td style="white-space:nowrap">${growthCell(r)}</td>
      <td class="muted" style="white-space:normal">${esc(r.why)}${r.warn ? ' <b class="bad">— أكبر من أي سنة باع فيها في الفاميلي دي، راجعه.</b>' : ''}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>الإجمالي</th><th style="white-space:normal">${fams.map((x) => `<span class="${x.shortfall > 0 ? 'bad' : x.shortfall < 0 ? 'warn' : 'ok'}">${esc(x.fam)} ${fmt(x.total)}/${fmt(x.target)}</span>`).join(' · ')}</th><th></th><th class="${shortfallOf(fams) > 0 ? 'warn' : 'ok'}">${fmt(sum(fams.map((x) => x.total)))}</th><th></th><th class="muted">${shortfallOf(fams) > 0 ? `الناقص ${fmt(shortfallOf(fams))} قطعة — شوف كارت «السقف والناقص» فوق.` : 'كل فاميلي مساوية لرقم الخطة'}</th></tr></tfoot>`;
}
function monthStarted(ym, today) { return String(today || localToday()).slice(0, 7) >= String(ym); }

// شهر واحد = نصيب التاجر من توزيعه السنوي، مش توزيع جديد على مسحوبات سنة كاملة.
// بنوزّع نصيب كل تاجر على الـ12 شهر بنسبة خطة الشهر، بأعداد صحيحة بتحافظ على:
//   مجموع شهور التاجر = توزيعه السنوي، ومجموع تجار الشهر = خطة الشهر.
function distributeMonths(qtys, colsTotal) {
  const R = qtys.length, C = colsTotal.length;
  const total = sum(colsTotal);
  const frac = qtys.map((q) => colsTotal.map((c) => (total > 0 ? (q * c) / total : 0)));
  const base = frac.map((r) => r.map((v) => Math.max(0, Math.floor(v))));
  const rd = qtys.map((q, i) => q - sum(base[i]));
  const cd = colsTotal.map((c, j) => c - sum(base.map((r) => r[j])));
  const cells = [];
  frac.forEach((r, i) => r.forEach((v, j) => cells.push([v - Math.floor(v), i, j])));
  cells.sort((a, b) => b[0] - a[0]);
  let guard = 0;
  for (const [, i, j] of cells) { if (rd[i] > 0 && cd[j] > 0) { base[i][j]++; rd[i]--; cd[j]--; } if (guard++ > 100000) break; }
  // لو صف ناقص وعمود ملّ: ننقل وحدة جوه نفس العمود من صف عنده زيادة
  guard = 0;
  while (rd.some((v) => v > 0) && guard++ < 5000) {
    const iNeed = rd.findIndex((v) => v > 0);
    let done = false;
    for (let j = 0; j < C && !done; j++) {
      const iFrom = rd.findIndex((v, i) => v < 0 && base[i][j] > 0);
      if (iFrom >= 0) { base[iFrom][j]--; base[iNeed][j]++; rd[iFrom]++; rd[iNeed]--; done = true; }
    }
    if (!done) break;
  }
  return base;
}
let _monthCache = { key: '', byFam: null };
function monthlyAllocation(mIdx) {
  const yearly = yearAllocation();
  const famRows = FAM.map((f, i) => yearly.rows.filter((r) => r.famIdx === i));
  const key = JSON.stringify(plan.matrix) + '|' + famRows.map((rs) => rs.map((r) => r.qty).join(',')).join(';');
  if (_monthCache.key !== key) {
    const byFam = famRows.map((rs, f) => {
      const qtys = rs.map((r) => r.qty);
      const famAlloc = sum(qtys);
      const famPlan = FT[f];
      let cols = plan.matrix[f].map((v) => (famPlan > 0 ? Math.round((v * famAlloc) / famPlan) : 0));
      // لازم مجموع الشهور = مجموع نصيب التجار بالظبط
      let diff = famAlloc - sum(cols);
      let k = 0;
      while (diff !== 0 && k < 1000) {
        const j = diff > 0 ? cols.indexOf(Math.max(...cols)) : cols.indexOf(Math.max(...cols.filter((v) => v > 0)));
        if (j < 0) break;
        if (diff > 0) { cols[j]++; diff--; } else if (cols[j] > 0) { cols[j]--; diff++; }
        k++;
      }
      return distributeMonths(qtys, cols);
    });
    _monthCache = { key, byFam };
  }
  const out = [];
  _monthCache.byFam.forEach((m, f) => famRows[f].forEach((r, i) => { if (m[i][mIdx] > 0) out.push({ dealer: r.dealer, fam: r.fam, famIdx: f, yearQty: r.qty, plan: m[i][mIdx] }); }));
  return out;
}
function renderActual() {
  const ym = $('p27Month').value || '2027-01';
  const mIdx = Number(ym.slice(5, 7)) - 1;
  const started = monthStarted(ym);
  const rows = monthlyAllocation(mIdx).map((r) => ({ ...r, act: started ? actualMonth(r.dealer.id, r.fam, ym) : null }));
  if (started) {
    // تاجر سلّم فعلاً في الشهر ومالوش خطة — لازم يظهر بدل ما يختفي
    const seen = new Set(rows.map((r) => r.famIdx + '|' + r.dealer.id));
    dealers().forEach((c) => {
      for (let f = 0; f < N; f++) {
        const act = actualMonth(c.id, FAM[f], ym);
        if (act !== 0 && !seen.has(f + '|' + c.id)) rows.push({ dealer: c, fam: FAM[f], famIdx: f, yearQty: 0, plan: 0, act });
      }
    });
  }
  rows.sort((a, b) => (a.famIdx - b.famIdx) || String(a.dealer.code || '').localeCompare(String(b.dealer.code || '')));
  const tp = sum(rows.map((r) => r.plan));
  if (!started) {
    $('p27ActualTbl').innerHTML = `<thead><tr><th>التاجر</th><th>الفاميلي</th><th>خطة الشهر</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td style="white-space:nowrap">${esc(r.dealer.code || '')} ${esc(r.dealer.name || '')}</td><td>${esc(r.fam)}</td><td><b>${fmt(r.plan)}</b></td></tr>`).join('')}
      </tbody><tfoot><tr><th>الإجمالي</th><th></th><th class="ok">${fmt(tp)}</th></tr></tfoot>`;
    $('p27ActualNote').innerHTML = `<span class="muted">خطة الشهر دي جزء من التوزيع السنوي فوق (نصيب كل تاجر × خطة الشهر ÷ خطة الفاميلي) — مفيش توزيع تاني بيتحسب هنا. والشهر لسه ما بدأش في 2027، فبنعرض الخطة لوحدها من غير مقارنة، ومش بنقارن شهر 2027 بشهر 2026 كأنهم نفس الفترة.</span>`;
    return;
  }
  const ta = sum(rows.map((r) => r.act));
  $('p27ActualTbl').innerHTML = `<thead><tr><th>التاجر</th><th>الفاميلي</th><th>خطة الشهر</th><th>المسلَّم فعلاً</th><th>%</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td style="white-space:nowrap">${esc(r.dealer.code || '')} ${esc(r.dealer.name || '')}</td><td>${esc(r.fam)}</td><td>${fmt(r.plan)}</td><td><b>${fmt(r.act)}</b></td>
      <td class="${r.act >= r.plan && r.plan > 0 ? 'ok' : r.plan > 0 && r.act === 0 ? 'bad' : ''}">${r.plan > 0 ? Math.round(r.act / r.plan * 100) + '%' : '—'}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>الإجمالي</th><th></th><th>${fmt(tp)}</th><th class="ok">${fmt(ta)}</th><th>${tp ? Math.round(ta / tp * 100) + '%' : '—'}</th></tr></tfoot>`;
  $('p27ActualNote').innerHTML = `<span class="muted">خطة الشهر = نصيب التاجر من التوزيع السنوي (مش توزيع جديد). الفعلي = المسلَّم بالصنف في الشهر ده ناقص المرتجعات، من نفس مصدر التارجت.</span>`;
}
function renderAll() { renderKpis(); renderPlan(); renderFamSum(); renderStarters(); renderMapping(); renderAlloc(); renderActual(); }

/* ---------------- التهيئة ---------------- */
if ($('p27Month')) {
  $('p27Month').innerHTML = MONTHS.map((m, i) => `<option value="2027-${String(i + 1).padStart(2, '0')}">${m} 2027</option>`).join('');
  const t = localToday();
  $('p27Month').value = String(t).slice(0, 4) === '2027' ? String(t).slice(0, 7) : '2027-01';
  $('p27Month').addEventListener('change', renderActual);
}
if ($('p27TradeOnly')) {
  $('p27TradeOnly').checked = plan.tradeOnly !== false;
  $('p27TradeOnly').addEventListener('change', () => { plan.tradeOnly = $('p27TradeOnly').checked; savePlan(); renderAll(); });
}
if ($('p27StartAll')) $('p27StartAll').addEventListener('change', renderStarters);
if ($('p27Growth')) {
  $('p27Growth').value = plan.guard.maxGrowthPct;
  $('p27Growth').addEventListener('change', () => { plan.guard.maxGrowthPct = Math.max(0, Number($('p27Growth').value) || 0); savePlan(); renderAll(); });
}
if ($('p27Reset')) $('p27Reset').addEventListener('click', () => {
  if (!confirm('ترجّع الخطة الأصلية 5,090 زي ما جت من ملف التارجت؟ أي تعديل عملته عليها هيتمسح.')) return;
  const g = plan.guard, map = plan.mapping, tr = plan.tradeOnly;
  plan = fresh(); plan.guard = g; plan.mapping = map; plan.tradeOnly = tr;
  savePlan(); renderAll();
});
renderAll();
window.erpTarget2027 = { plan: () => plan, rebalance, allocate, marginsOk, yearAllocation, monthlyAllocation, base2026, bestYear, actualMonth, monthStarted, total2026, starterOf, shortfallOf, surplusOf };
