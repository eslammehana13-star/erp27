/* =========================================================
   dash-charts.js — رسوم بيانية بسيطة (Canvas) للداشبورد
   بتاخد أرقام جاهزة من البرنامج وبترسمها بس. مفيش أي حساب هنا
   غير تحويل الأرقام لطول البار/نقطة على الخط.
   ========================================================= */

const GRID = '#EFEDF9';
const AXIS = '#A29EBC';
const C1 = '#B9A6FB';
const C2 = '#6C4BE8';
const C3 = '#5433C9';
const FONT = "'Cairo','Dubai','Segoe UI',Tahoma,sans-serif";

function fit(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const host = canvas.parentElement || canvas;
  const w = Math.max(260, Math.round(host.getBoundingClientRect().width || canvas.clientWidth || 640));
  const h = Number(canvas.dataset.h || 220);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = '100%';
  canvas.style.height = h + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

/** 1250000 -> 1.3م · 42000 -> 42 ألف · 850 -> 850 */
export function shortNum(v) {
  const n = Number(v) || 0;
  const a = Math.abs(n);
  if (a >= 1000000) return (Math.round((n / 1000000) * 10) / 10).toLocaleString('en-US') + 'م';
  if (a >= 10000) return Math.round(n / 1000).toLocaleString('en-US') + ' ألف';
  return Math.round(n).toLocaleString('en-US');
}

function gridLines(ctx, w, h, padTop, padBottom, rows) {
  ctx.strokeStyle = GRID;
  ctx.lineWidth = 1;
  for (let i = 0; i <= rows; i++) {
    const y = Math.round(padTop + ((h - padTop - padBottom) * i) / rows) + 0.5;
    ctx.beginPath();
    ctx.moveTo(2, y);
    ctx.lineTo(w - 2, y);
    ctx.stroke();
  }
}

/** بارات رأسية. data = { labels:[], values:[], highlightLast:true } */
export function barChart(canvas, data) {
  const { ctx, w, h } = fit(canvas);
  const labels = data.labels || [];
  const values = (data.values || []).map((v) => Number(v) || 0);
  if (!values.length) return;
  const padTop = 32;
  const padBottom = 26;
  const max = Math.max.apply(null, values.concat([1]));
  gridLines(ctx, w, h, padTop, padBottom, 3);

  const step = (w - 8) / values.length;
  const bw = Math.max(10, Math.min(46, step * 0.5));
  const base = h - padBottom;

  values.forEach((v, i) => {
    const cx = 4 + step * (i + 0.5);
    const bh = Math.max(v > 0 ? 4 : 0, (v / max) * (base - padTop));
    const x = cx - bw / 2;
    const y = base - bh;
    const last = data.highlightLast !== false && i === values.length - 1;
    const g = ctx.createLinearGradient(0, y, 0, base);
    if (last) {
      g.addColorStop(0, C2);
      g.addColorStop(1, C3);
    } else {
      g.addColorStop(0, C1);
      g.addColorStop(1, '#D9CEFD');
    }
    ctx.fillStyle = g;
    roundRect(ctx, x, y, bw, Math.max(bh, 1), Math.min(8, bw / 2));
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.fillStyle = last ? '#4B2BC7' : AXIS;
    ctx.font = '700 10.5px ' + FONT;
    if (bw > 26) ctx.fillText(shortNum(v), cx, y - 6);

    ctx.fillStyle = last ? '#4B2BC7' : AXIS;
    ctx.font = '600 10.5px ' + FONT;
    ctx.fillText(labels[i] || '', cx, h - 8);
  });
}

/** خط منحني بمنطقة تحته. data = { labels:[], values:[] } */
export function lineChart(canvas, data) {
  const { ctx, w, h } = fit(canvas);
  const labels = data.labels || [];
  const values = (data.values || []).map((v) => Number(v) || 0);
  if (!values.length) return;
  const padTop = 28;
  const padBottom = 26;
  const padSide = 10;
  const max = Math.max.apply(null, values.concat([1]));
  const base = h - padBottom;
  const usable = base - padTop;
  const stepX = values.length > 1 ? (w - padSide * 2) / (values.length - 1) : 0;
  const pts = values.map((v, i) => ({
    x: padSide + stepX * i,
    y: base - (v / max) * usable,
    v,
  }));
  gridLines(ctx, w, h, padTop, padBottom, 3);

  // المنطقة
  const area = ctx.createLinearGradient(0, padTop, 0, base);
  area.addColorStop(0, 'rgba(108,75,232,.22)');
  area.addColorStop(1, 'rgba(108,75,232,0)');
  ctx.beginPath();
  ctx.moveTo(pts[0].x, base);
  ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const c = pts[i];
    const mx = (p.x + c.x) / 2;
    ctx.bezierCurveTo(mx, p.y, mx, c.y, c.x, c.y);
  }
  ctx.lineTo(pts[pts.length - 1].x, base);
  ctx.closePath();
  ctx.fillStyle = area;
  ctx.fill();

  // الخط
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1];
    const c = pts[i];
    const mx = (p.x + c.x) / 2;
    ctx.bezierCurveTo(mx, p.y, mx, c.y, c.x, c.y);
  }
  ctx.strokeStyle = C2;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // النقط والقيم
  pts.forEach((p, i) => {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = C2;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    if (values.length <= 13 && stepX > 34) {
      ctx.fillStyle = AXIS;
      ctx.font = '700 10px ' + FONT;
      ctx.fillText(shortNum(p.v), p.x, p.y - 10);
    }
    ctx.fillStyle = AXIS;
    ctx.font = '600 10.5px ' + FONT;
    ctx.fillText(labels[i] || '', p.x, h - 8);
  });
}

/** يرسم تاني لما الصفحة/الكارت يتغير مقاسه */
export function watch(canvas, draw) {
  if (!canvas) return;
  let t = 0;
  const again = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      try {
        draw();
      } catch (e) {
        /* الشكل بس: لو الرسم فشل الصفحة تفضل شغالة */
      }
    }, 80);
  };
  window.addEventListener('resize', again);
  if (window.ResizeObserver && canvas.parentElement) {
    try {
      new ResizeObserver(again).observe(canvas.parentElement);
    } catch (e) {
      /* متصفح قديم */
    }
  }
  window.addEventListener('erp:tabshown', again);
}
