// خطة 2027: تارجت 5,090 قطعة بالفاميلي والشهور، وتوزيعه على التجار على أساس المسلَّم 2026.
// المصدر الوحيد للمسلَّم = deliveredFamilyMatrix من dealer-targets.js (Line-level delivered + المرتجعات بالسالب).
// مفيش أي حساب جديد للبيع هنا، ومفيش لمس لأي مفتاح تخزين قديم — خطة 2027 في مفتاح جديد لوحده.
import { esc, getAll, STORAGE_KEYS, getModelFamily, getFamilies, isTradeDealer, localToday } from './erp-data-layer.js?v=r6';
import { deliveredFamilyMatrix } from './dealer-targets.js?v=r5';
import { MONTHS } from './erp-constants.js?v=r4';

const KEY = 'erp_target_2027';
const FAM = ['FS90', 'PCG', 'PLC', 'PRF', 'PDC', 'PCP/SDA'];
const FAM_AR = { FS90: 'بوتاجازات 90 (FS90)', PCG: 'طبخ مدمج (PCG) — بدون FS90', PLC: 'غسالات (PLC)', PRF: 'ثلاجات (PRF)', PDC: 'غسالات أطباق (PDC)', 'PCP/SDA': 'أجهزة صغيرة (PCP/SDA)' };
const FT = [1537, 388, 340, 499, 978, 1348];
const MT = [764, 305, 713, 305, 255, 458, 407, 407, 458, 254, 560, 204];
const BASE_MATRIX = [[231, 92, 215, 92, 78, 138, 123, 123, 138, 77, 169, 61], [59, 23, 54, 23, 19, 35, 31, 31, 35, 19, 43, 16], [50, 22, 47, 21, 17, 30, 26, 26, 30, 19, 36, 16], [74, 29, 69, 30, 25, 47, 42, 42, 44, 24, 54, 19], [147, 58, 139, 58, 49, 87, 77, 77, 90, 48, 110, 38], [203, 81, 189, 81, 67, 121, 108, 108, 121, 67, 148, 54]];
const APP_FAMS = ['بوتاجازات', 'أفران', 'أسطح طبخ', 'شفاطات', 'غسالات', 'غسالات أطباق', 'ثلاجات', 'ميكروويف', 'مكانس', 'مكاوي', 'تحضير الطعام', 'مشروبات'];
const DEFAULT_MAP = { FS90: ['بوتاجازات'], PCG: ['أفران', 'أسطح طبخ', 'شفاطات'], PLC: ['غسالات'], PRF: ['ثلاجات'], PDC: ['غسالات أطباق'], 'PCP/SDA': ['ميكروويف', 'مكانس', 'مكاوي', 'تحضير الطعام', 'مشروبات'] };
const DEFAULT_GUARD = { starterPct: 3, maxGrowthPct: 40 };
const N = 6, M = 12;
const sum = (a) => a.reduce((x, y) => x + (Number(y) || 0), 0);
const fmt = (v) => (Number(v) || 0).toLocaleString('en-US');

/* ---------------- الخطة: تحميل/حفظ ---------------- */
function fresh() {
  return { v: 1, year: 2027, familyTotals: FT.slice(), monthTotals: MT.slice(), matrix: BASE_MATRIX.map((r) => r.slice()),
    mapping: JSON.parse(JSON.stringify(DEFAULT_MAP)), guard: { ...DEFAULT_GUARD }, tradeOnly: true, updatedAt: null };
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

/* ---------------- التوزيع ---------------- */
function allocate(famIdx, target, ds) {
  const g = plan.guard, fam = FAM[famIdx];
  const bases = ds.map((c) => Math.max(base2026(c.id, fam), 0));
  const baseTotal = sum(bases);
  const starterIdx = ds.map((c, i) => i).filter((i) => bases[i] <= 0);
  const starterQty = starterIdx.length ? Math.round(target * (Number(g.starterPct) || 0) / 100) : 0;
  const out = ds.map(() => 0);
  let capRelaxed = false, cappedIdx = new Set();

  if (baseTotal <= 0) {
    // مفيش أي مسحوبات 2026 للعيلة دي: بالتساوي
    const each = Math.floor(target / Math.max(ds.length, 1));
    out.fill(each);
    let left0 = target - sum(out);
    for (let i = 0; left0 > 0 && i < ds.length; i++, left0--) out[i]++;
  } else {
    const pool = Math.max(target - starterQty * starterIdx.length, 0);
    const prop = bases.map((b) => (b > 0 ? pool * b / baseTotal : 0));
    const cap = bases.map((b) => (b > 0 ? b * (1 + (Number(g.maxGrowthPct) || 0) / 100) : 0));
    let cur = prop.map((v, i) => Math.min(v, cap[i] || 0));
    let excess = pool - sum(cur);
    if (excess > 0.5) {
      for (let it = 0; it < 12 && excess > 0.5; it++) {
        const room = cur.map((v, i) => (bases[i] > 0 ? Math.max(cap[i] - v, 0) : 0));
        const rt = sum(room);
        if (rt <= 0) break;
        const add = Math.min(excess, rt);
        cur = cur.map((v, i) => v + add * room[i] / rt);
        excess = pool - sum(cur);
      }
    }
    if (excess > 0.5) {
      // حد النمو مش كفاية لتارجت العيلة: التوزيع بالنسبة على المسحوبات، والفرق بيظهر في التنبيه
      capRelaxed = true;
      cur = prop.slice();
    } else {
      cur.forEach((v, i) => { if (bases[i] > 0 && v < prop[i] - 0.5) cappedIdx.add(i); });
    }
    // أعداد صحيحة: العميل الجديد بنسبته بالظبط، والباقي بالكسور الأكبر
    starterIdx.forEach((i) => { out[i] = Math.min(starterQty, target); });
    const nonStart = bases.map((_, i) => i).filter((i) => bases[i] > 0);
    nonStart.forEach((i) => { out[i] = Math.max(0, Math.floor(cur[i])); });
    let left = target - sum(out);
    const order = nonStart.slice().sort((a, b) => (cur[b] - Math.floor(cur[b])) - (cur[a] - Math.floor(cur[a])));
    let k = 0;
    while (left > 0 && order.length) { out[order[k % order.length]]++; left--; k++; if (k > 20000) break; }
    while (left < 0 && order.length) {
      const pick = order.find((i) => out[i] > 0);
      if (pick === undefined) break;
      out[pick]--; left++;
    }
  }

  return ds.map((c, i) => {
    const base = bases[i], qty = out[i], best = bestYear(c.id, fam);
    let why;
    if (baseTotal <= 0) why = `مفيش أي تاجر باع ${fam} في 2026، فالتارجت اتقسّم بالتساوي على التجار.`;
    else if (base <= 0) why = `مالوش مسحوبات ${fam} في 2026 — خد نسبة البداية ${g.starterPct}% من تارجت العيلة (${fmt(qty)})، راجعها لو مش مناسب.`;
    else {
      const share = Math.round(base / baseTotal * 100);
      why = `مسحوباته ${fam} في 2026 كانت ${fmt(base)} من ${fmt(baseTotal)} (${share}%) — فخد نفس نسبته من تارجت 2027.`;
      if (capRelaxed) why += ` تارجت العيلة أكبر من اللي حد النمو ${g.maxGrowthPct}% بيسمح بيه، فالنمو هنا ماشي بالنسبة.`;
      else if (cappedIdx.has(i)) why += ` نزل عن النسبة لأن النمو اتقصّ عند ${g.maxGrowthPct}%.`;
    }
    return { dealer: c, base, qty, best, why, capRelaxed, growth: base > 0 ? (qty / base - 1) * 100 : null, warn: best > 0 && qty > best };
  });
}
function yearAllocation() {
  const ds = dealers();
  const rows = [];
  for (let f = 0; f < N; f++) allocate(f, FT[f], ds).forEach((r) => { if (r.base > 0 || r.qty > 0) rows.push({ ...r, fam: FAM[f], famIdx: f }); });
  return { ds, rows };
}

/* ---------------- الرسم ---------------- */
const $ = (id) => document.getElementById(id);
function renderKpis() {
  const { ds, rows } = yearAllocation();
  const covered = rows.filter((r) => r.base > 0).length;
  const warn = rows.filter((r) => r.warn).length;
  const ok = marginsOk();
  const relaxed = FAM.filter((f, i) => { const a = allocate(i, FT[i], ds); return a.length && a[0].capRelaxed; });
  $('p27Kpis').innerHTML = [
    ['إجمالي التارجت 2027', fmt(sum(FT)) + ' قطعة', 'ok'],
    ['التجار الموزّعين', fmt(ds.length), ''],
    ['سطور فيها مسحوبات 2026', fmt(covered) + ' من ' + fmt(rows.length), ''],
    ['تنبيهات (تارجت أكبر من أي سنة)', fmt(warn), warn ? 'bad' : ''],
    ['فاميلي فوق حد النمو', relaxed.length ? relaxed.join(' · ') : 'مفيش', relaxed.length ? 'bad' : 'ok'],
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
function renderMapping() {
  const fams = [...new Set([...APP_FAMS, ...getFamilies()])];
  const ds = dealers();
  $('p27Map').innerHTML = `<p class="muted">البرنامج بيصنّف الأصناف بعائلات عربي، والتارجت جاي بعائلات الساب. الربط ده هو اللي بيحدد مسحوبات كل تاجر في كل عيلة — عدّله لو مش مطابق.</p>
    <table><thead><tr><th>عيلة الخطة</th><th>عائلات البرنامج اللي بتتحسب عليها</th><th>مسحوبات 2026 (قطع)</th></tr></thead><tbody>
    ${FAM.map((f) => {
      const chosen = famListFor(f);
      const b = ds.reduce((s, c) => s + base2026(c.id, f), 0);
      return `<tr><td><b>${esc(FAM_AR[f] || f)}</b></td><td style="white-space:normal">${fams.map((a) => `<label class="muted" style="margin-inline-end:10px;white-space:nowrap"><input type="checkbox" class="p27map" data-f="${f}" value="${esc(a)}" ${chosen.includes(a) ? 'checked' : ''}> ${esc(a)}</label>`).join('')}</td><td>${fmt(b)}</td></tr>`;
    }).join('')}</tbody></table>`;
  $('p27Map').querySelectorAll('.p27map').forEach((cb) => cb.addEventListener('change', () => {
    const f = cb.dataset.f;
    const list = new Set(famListFor(f));
    if (cb.checked) list.add(cb.value); else list.delete(cb.value);
    plan.mapping[f] = [...list]; savePlan(); renderAll();
  }));
}
function renderAlloc() {
  const { rows } = yearAllocation();
  const byFam = FAM.map((f, i) => rows.filter((r) => r.famIdx === i).reduce((s, r) => s + r.qty, 0));
  const chk = byFam.map((v, i) => (v === FT[i] ? 'ok' : 'bad'));
  $('p27AllocTbl').innerHTML = `<thead><tr><th>التاجر</th><th>الفاميلي</th><th>مسحوبات 2026</th><th>تارجت 2027</th><th>النمو</th><th>ليه خد النسبة دي</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td style="white-space:nowrap">${esc(r.dealer.code || '')} ${esc(r.dealer.name || '')}</td><td>${esc(r.fam)}</td><td>${fmt(r.base)}</td><td><b>${fmt(r.qty)}</b></td>
      <td class="${r.growth == null ? 'muted' : r.growth > 0 ? 'ok' : ''}">${r.growth == null ? 'عميل جديد' : (r.growth > 0 ? '+' : '') + r.growth.toFixed(0) + '%'}</td>
      <td class="muted" style="white-space:normal">${esc(r.why)}${r.warn ? ' <b class="bad">— أكبر من أي سنة باع فيها في العيلة دي</b>' : ''}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>الإجمالي</th><th style="white-space:normal">${FAM.map((f, i) => `<span class="${chk[i]}">${esc(f)} ${fmt(byFam[i])}/${fmt(FT[i])}</span>`).join(' · ')}</th><th></th><th class="ok">${fmt(sum(byFam))}</th><th></th><th class="muted">كل فاميلي لازم تساوي رقم الخطة</th></tr></tfoot>`;
}
function renderActual() {
  const ym = $('p27Month').value || '2027-01';
  const mIdx = Number(ym.slice(5, 7)) - 1;
  const { ds } = yearAllocation();
  const rows = [];
  for (let f = 0; f < N; f++) {
    allocate(f, plan.matrix[f][mIdx], ds).forEach((r) => {
      const act = actualMonth(r.dealer.id, FAM[f], ym);
      if (r.qty > 0 || act !== 0) rows.push({ dealer: r.dealer, fam: FAM[f], plan: r.qty, act });
    });
  }
  const tp = sum(rows.map((r) => r.plan)), ta = sum(rows.map((r) => r.act));
  $('p27ActualTbl').innerHTML = `<thead><tr><th>التاجر</th><th>الفاميلي</th><th>خطة الشهر</th><th>المسلَّم فعلاً</th><th>%</th></tr></thead><tbody>
    ${rows.map((r) => `<tr><td style="white-space:nowrap">${esc(r.dealer.code || '')} ${esc(r.dealer.name || '')}</td><td>${esc(r.fam)}</td><td>${fmt(r.plan)}</td><td><b>${fmt(r.act)}</b></td>
      <td class="${r.act >= r.plan && r.plan > 0 ? 'ok' : r.plan > 0 && r.act === 0 ? 'bad' : ''}">${r.plan > 0 ? Math.round(r.act / r.plan * 100) + '%' : '—'}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>الإجمالي</th><th></th><th>${fmt(tp)}</th><th class="ok">${fmt(ta)}</th><th>${tp ? Math.round(ta / tp * 100) + '%' : '—'}</th></tr></tfoot>`;
}
function renderAll() { renderKpis(); renderPlan(); renderMapping(); renderAlloc(); renderActual(); }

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
if ($('p27Starter')) {
  $('p27Starter').value = plan.guard.starterPct;
  $('p27Growth').value = plan.guard.maxGrowthPct;
  $('p27Starter').addEventListener('change', () => { plan.guard.starterPct = Math.max(0, Number($('p27Starter').value) || 0); savePlan(); renderAll(); });
  $('p27Growth').addEventListener('change', () => { plan.guard.maxGrowthPct = Math.max(0, Number($('p27Growth').value) || 0); savePlan(); renderAll(); });
}
if ($('p27Reset')) $('p27Reset').addEventListener('click', () => {
  if (!confirm('ترجّع الخطة الأصلية 5,090 زي ما جت من ملف التارجت؟ أي تعديل عملته عليها هيتمسح.')) return;
  const g = plan.guard, map = plan.mapping, tr = plan.tradeOnly;
  plan = fresh(); plan.guard = g; plan.mapping = map; plan.tradeOnly = tr;
  savePlan(); renderAll();
});
renderAll();
window.erpTarget2027 = { plan: () => plan, rebalance, allocate, marginsOk, yearAllocation, base2026, bestYear, actualMonth };
